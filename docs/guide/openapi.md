# OpenAPI and WSDL

mock-server can generate mock expectations automatically from two types of API specification:

- **[OpenAPI v3.0 & v3.1](https://swagger.io/docs/specification/basic-structure/)** — REST/HTTP APIs described in JSON
  or YAML, including 3.1-specific constructs (`$ref` siblings, `type` as an array such as `type: [string, "null"]`, and
  the `webhooks` top-level key). Use OpenAPI specs both to [generate
  expectations](#generate-expectations-from-openapi) and as [request
  matchers](request-matchers.md#match-the-operations-of-an-openapi-specification) for verification and log filtering.
- **[WSDL 1.1](https://www.w3.org/TR/wsdl11/)** — SOAP services. Use WSDL specs to [generate SOAP mock
  expectations](#generate-expectations-from-wsdl-soap); one expectation is created per operation.

OpenAPI specifications can be used in [**request
matchers**](request-matchers.md#match-the-operations-of-an-openapi-specification) for:

- expectation [**request matchers**](request-matchers.md#match-the-operations-of-an-openapi-specification)
- **verifying requests** ([Verification](verification.md)) and **verifying request sequences** ([Verification](verification.md))
- [**clearing logs**](clearing-and-resetting.md)
- retrieving **logs** ([Logging and debugging](debugging.md)), **recorded requests** ([Logging and debugging](debugging.md)) and **expectations**
  ([Logging and debugging](debugging.md))

OpenAPI specifications can also be used to [**generate expectations**](#generate-expectations-from-openapi) with
example responses. For SOAP services, see [**Generate Expectations From WSDL
(SOAP)**](#generate-expectations-from-wsdl-soap).

Two features make the OpenAPI workflow especially useful for testing pipelines:

- **[Idempotent incremental sync](#incremental--idempotent-re-import)** — re-importing the same spec updates, adds, and
  prunes the generated expectations in place rather than duplicating them, so you can safely call `PUT
  /mockserver/openapi` on every test run or CI build.
- **[Contract testing against a live service](#contract-testing-against-a-live-service)** — use the OpenAPI spec as a
  request matcher to verify that real requests (or a real upstream's responses) conform to the contract, not just that
  they were sent.

## Capability overview

The table below shows which operations are available for each specification format. OpenAPI supports the full feature
set; WSDL is limited to generating mock expectations.

| Capability | OpenAPI v3 | WSDL 1.1 (SOAP) |
| --- | --- | --- |
| Generate mock expectations | [Yes](#generate-expectations-from-openapi) | [Yes](#generate-expectations-from-wsdl-soap) |
| Use as a request matcher | [Yes](request-matchers.md#match-the-operations-of-an-openapi-specification) | No |
| Verify received requests | Yes ([Verification](verification.md)) | No |
| Clear / filter the request log | [Yes](clearing-and-resetting.md) | No |
| Contract testing against a live service | [Yes](#contract-testing-against-a-live-service) | No |
| Idempotent incremental re-import | [Yes](#incremental--idempotent-re-import) | No |

## Generate a response body from an inline JSON schema

If you only need a single response with a realistic, type-correct body — and do not want to attach a whole OpenAPI
specification — a response can carry a plain [JSON Schema](https://json-schema.org) directly using the
`generateFromSchema` field. At response time mock-server generates a schema-valid JSON body from it, using the same
example generator as the OpenAPI path, so the generated body honours `type`, `required`, `enum`, `default`, arrays and
nested objects.

This is only used when the response has no explicit `body` — an explicit body always takes precedence — and a schema
that cannot be parsed simply leaves the body unset (and is logged) rather than failing the request. The schema is read
with OpenAPI 3.0 rules, so keywords that OpenAPI 3.0 does not define, such as `$schema` or `const`, may not be honoured
in the generated body; they do not log a warning, and are listed in the log at `DEBUG` level.

The `generateFromSchema` field takes the JSON Schema as a string. The Java, .NET, Python, Ruby and Rust clients expose a
typed setter (`withGenerateFromSchema` / the `GenerateFromSchema` property / `with_generate_from_schema` in Python and
Ruby / `generate_from_schema` in Rust); JavaScript submits the raw expectation JSON directly; the remaining clients (Go,
PHP) have no typed setter, so they submit the same expectation as raw JSON via the `PUT /mockserver/expectation` REST
endpoint.

### Generate a response body from an inline json schema

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/users/1")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withGenerateFromSchema("{" +
                "\"type\":\"object\"," +
                "\"required\":[\"id\",\"status\"]," +
                "\"properties\":{" +
                "\"id\":{\"type\":\"integer\"}," +
                "\"status\":{\"type\":\"string\",\"enum\":[\"ACTIVE\",\"DISABLED\"]}," +
                "\"tags\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}" +
                "}}")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/users/1"
    },
    "httpResponse": {
        "statusCode": 200,
        "generateFromSchema": "{\"type\":\"object\",\"required\":[\"id\",\"status\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"status\":{\"type\":\"string\",\"enum\":[\"ACTIVE\",\"DISABLED\"]},\"tags\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}}}"
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
import json

from mockserver import HttpRequest, HttpResponse, MockServerClient

schema = json.dumps({
    "type": "object",
    "required": ["id", "status"],
    "properties": {
        "id": {"type": "integer"},
        "status": {"type": "string", "enum": ["ACTIVE", "DISABLED"]},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
})

client = MockServerClient("localhost", 1080)
client.when(HttpRequest(path="/users/1")).respond(
    HttpResponse(status_code=200).with_generate_from_schema(schema)
)
```

**Ruby**

```ruby
require 'json'
require 'mockserver-client'

schema = JSON.generate({
  'type' => 'object',
  'required' => %w[id status],
  'properties' => {
    'id' => { 'type' => 'integer' },
    'status' => { 'type' => 'string', 'enum' => %w[ACTIVE DISABLED] },
    'tags' => { 'type' => 'array', 'items' => { 'type' => 'string' } }
  }
})

client = MockServer::Client.new('localhost', 1080)
client.when(MockServer::HttpRequest.new(path: '/users/1')).respond(
  MockServer::HttpResponse.new(status_code: 200).with_generate_from_schema(schema)
)
```

**Go**

```go
import (
    "bytes"
    "encoding/json"
    "net/http"
)

// The Go client's HttpResponse has no GenerateFromSchema field, so submit the
// same expectation as raw JSON via the REST API.
schema, _ := json.Marshal(map[string]interface{}{
    "type":     "object",
    "required": []string{"id", "status"},
    "properties": map[string]interface{}{
        "id":     map[string]string{"type": "integer"},
        "status": map[string]interface{}{"type": "string", "enum": []string{"ACTIVE", "DISABLED"}},
        "tags":   map[string]interface{}{"type": "array", "items": map[string]string{"type": "string"}},
    },
})
payload, _ := json.Marshal(map[string]interface{}{
    "httpRequest":  map[string]string{"path": "/users/1"},
    "httpResponse": map[string]interface{}{"statusCode": 200, "generateFromSchema": string(schema)},
})

req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/expectation", bytes.NewReader(payload))
req.Header.Set("Content-Type", "application/json")
http.DefaultClient.Do(req)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request().WithPath("/users/1")
).Respond(new HttpResponse
{
    StatusCode = 200,
    GenerateFromSchema =
        "{\"type\":\"object\"," +
        "\"required\":[\"id\",\"status\"]," +
        "\"properties\":{" +
        "\"id\":{\"type\":\"integer\"}," +
        "\"status\":{\"type\":\"string\",\"enum\":[\"ACTIVE\",\"DISABLED\"]}," +
        "\"tags\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}" +
        "}}"
});
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(HttpRequest::new().path("/users/1"))
    .respond(
        HttpResponse::new()
            .status_code(200)
            .generate_from_schema(
                r#"{"type":"object","required":["id","status"],"properties":{"id":{"type":"integer"},"status":{"type":"string","enum":["ACTIVE","DISABLED"]},"tags":{"type":"array","items":{"type":"string"}}}}"#,
            ),
    )
    .unwrap();
```

**PHP**

```php
// The PHP client's HttpResponse has no generateFromSchema setter, so submit the
// same expectation as raw JSON via the REST API.
$schema = json_encode([
    'type' => 'object',
    'required' => ['id', 'status'],
    'properties' => [
        'id' => ['type' => 'integer'],
        'status' => ['type' => 'string', 'enum' => ['ACTIVE', 'DISABLED']],
        'tags' => ['type' => 'array', 'items' => ['type' => 'string']],
    ],
]);

$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'httpRequest' => ['path' => '/users/1'],
        'httpResponse' => ['statusCode' => 200, 'generateFromSchema' => $schema],
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "path" : "/users/1"
  },
  "httpResponse" : {
    "statusCode" : 200,
    "generateFromSchema" : "{\"type\":\"object\",\"required\":[\"id\",\"status\"],\"properties\":{\"id\":{\"type\":\"integer\"},\"status\":{\"type\":\"string\",\"enum\":[\"ACTIVE\",\"DISABLED\"]},\"tags\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}}}"
  }
}'
```

<!-- /tabs -->

## Generate expectations from OpenAPI

mock-server supports **open api expectations** containing the following fields:

- **specUrlOrPayload** - mandatory value containing an [**OpenAPI
  v3**](https://swagger.io/docs/specification/basic-structure/) specifications in either JSON or YAML format as an:
  - **[HTTP/HTTPS URL](#create-expectation-from-a-remote-specification)** — any URL works, including ones without a
    `.json` / `.yaml` suffix such as Spring's `/v3/api-docs` or a URL with a query string; the URL may also be served by
    this server itself
  - **[File URL](#create-expectation-from-file-path)**
  - **[classpath location](#create-expectation-from-classpath-location)** (without the classpath: scheme)
  - **[inline JSON object](#create-expectation-from-an-inline-json-specification)**
  - **[inline escaped YAML string](#create-expectation-from-an-inline-yaml-specification)**
- **[operationsAndResponses](#create-expectation-from-a-remote-specification-filtering-operations-and-controlling-response-bodies)**
  - optional value that specifies which specifies operations are included, if not specified all operations are included
  - specified which response body when multiple response bodies are specified (i.e. different status codes), if not
    specified the first response body is used
  - fields names are **operationId** indicating the operation in the OpenAPI specification
  - field values are a string **statusCode** (such as "200", "400" or "default") indicating the response body for the
    specified operation

For each **open api expectations** mock-server creates multiple **[request matcher
expectations](creating-expectations.md)** as follows:

- **request matcher**
  - each expectation will use an [**open api request
    matcher**](request-matchers.md#match-the-operations-of-an-openapi-specification) to match requests.
- **action**
  - a [**response**](response-actions.md) action is added to each
    expectation using [examples provided in the specification](https://swagger.io/docs/specification/adding-examples/)
  - if no examples are provided in the specification then the
    [**response**](response-actions.md) is auto-generated from
    schema definitions for response body and headers of the operation
  - if multiple response bodies are specified for an operation (i.e. different status codes) the first response body is
    used by default, however this can be controlled by using **operationsAndResponses**

If an [OpenAPI
specification](https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json)
is submitted with operation filtering as follows:

```java
{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationsAndResponses": {
        "showPetById": "200",
        "createPets": "500"
    }
}
```

Then the following expectations are created:

```java
{
  "priority": 0,
  "httpRequest": {
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": {
      "content-type": [
        "application/json"
      ]
    },
    "body": {
      "id": 0,
      "name": "some_string_value",
      "tag": "some_string_value"
    }
  },
  "times": {
    "unlimited": true
  },
  "timeToLive": {
    "unlimited": true
  }
}
```

```java
{
  "priority": 0,
  "httpRequest": {
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "createPets"
  },
  "httpResponse": {
    "statusCode": 500,
    "headers": {
      "content-type": [
        "application/json"
      ]
    },
    "body": {
      "code": 0,
      "message": "some_string_value"
    }
  },
  "times": {
    "unlimited": true
  },
  "timeToLive": {
    "unlimited": true
  }
}
```

### Create expectation from a remote specification

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectation(
            "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
        )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).openAPIExpectation({
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, OpenAPIExpectation

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json'
))
```

**Go**

```go
import (
    "bytes"
    "net/http"
)

// Go client submits OpenAPI expectations as raw JSON via the REST API
body := []byte(`{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
}`)
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(body))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// .NET client submits OpenAPI expectations as raw JSON via the REST API
using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json""
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
// Rust client submits OpenAPI expectations as raw JSON via the REST API
let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .body(r#"{
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
    }"#)
    .send()
    .unwrap();
```

**PHP**

```php
// PHP client submits OpenAPI expectations as raw JSON via the REST API
$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d '{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"
}'
```

<!-- /tabs -->

### Create expectation from a remote specification filtering operations and controlling response bodies

<!-- tabs -->

**Java**

```java
Map<String, String> operationsAndResponses = new HashMap<>();
operationsAndResponses.put("showPetById", "200");
operationsAndResponses.put("createPets", "500");
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectationWithStringResponses(
            "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
            operationsAndResponses
        )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).openAPIExpectation({
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationsAndResponses": {
        "showPetById": "200",
        "createPets": "500"
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, OpenAPIExpectation

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    operations_and_responses={
        "showPetById": "200",
        "createPets": "500"
    }
))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
  operations_and_responses: {
    'showPetById' => '200',
    'createPets' => '500'
  }
))
```

**Go**

```go
import (
    "bytes"
    "net/http"
)

// Go client submits OpenAPI expectations as raw JSON via the REST API
body := []byte(`{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationsAndResponses": {
        "showPetById": "200",
        "createPets": "500"
    }
}`)
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(body))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// .NET client submits OpenAPI expectations as raw JSON via the REST API
using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"",
    ""operationsAndResponses"": {
        ""showPetById"": ""200"",
        ""createPets"": ""500""
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
// Rust client submits OpenAPI expectations as raw JSON via the REST API
let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .body(r#"{
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "operationsAndResponses": {
            "showPetById": "200",
            "createPets": "500"
        }
    }"#)
    .send()
    .unwrap();
```

**PHP**

```php
// PHP client submits OpenAPI expectations as raw JSON via the REST API
$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
        'operationsAndResponses' => [
            'showPetById' => '200',
            'createPets' => '500',
        ],
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d '{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationsAndResponses": {
        "showPetById": "200",
        "createPets": "500"
    }
}'
```

<!-- /tabs -->

### Create expectation from file path

The server reads the file, so the path is one on the server's file system (in a container, a file mounted into it);
the example check has no such file and does not run the REST API tab.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectation(
            "file:/path/to/openapi_petstore_example.json"
        )
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).openAPIExpectation({
    "specUrlOrPayload": "file:/path/to/openapi_petstore_example.json"
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, OpenAPIExpectation

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload="file:/path/to/openapi_petstore_example.json"
))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: 'file:/path/to/openapi_petstore_example.json'
))
```

**Go**

```go
import (
    "bytes"
    "net/http"
)

body := []byte(`{
    "specUrlOrPayload": "file:/path/to/openapi_petstore_example.json"
}`)
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(body))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""file:/path/to/openapi_petstore_example.json""
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .body(r#"{
        "specUrlOrPayload": "file:/path/to/openapi_petstore_example.json"
    }"#)
    .send()
    .unwrap();
```

**PHP**

```php
$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => 'file:/path/to/openapi_petstore_example.json',
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d '{
    "specUrlOrPayload": "file:/path/to/openapi_petstore_example.json"
}'
```

<!-- /tabs -->

### Create expectation from classpath location

> [!WARNING]
> **Differs from MockServer.** A class path location is looked up in the roots of the startup property
> `mockServer.classPath` (`MOCK_SERVER_CLASS_PATH`): directories and jars in order, separated like a Java class
> path, then the file system; without the property, only the file system. MockServer's own jar is never on it, so
> its bundled example specifications are not there. The [Java launcher](../java-launcher.md) passes the test JVM's
> class path. See [the divergences](../divergences.md) ("Where class-path resources come from").

The example needs `org/mockserver/openapi/openapi_petstore_example.json` under one of those roots, so the example
check does not run it.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectation("org/mockserver/openapi/openapi_petstore_example.json")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).openAPIExpectation({
    "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json"
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, OpenAPIExpectation

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload="org/mockserver/openapi/openapi_petstore_example.json"
))
```

The Python client sends the location as it is; the server resolves it.

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: 'org/mockserver/openapi/openapi_petstore_example.json'
))
```

The Ruby client sends the location as it is; the server resolves it.

**Go**

```go
import (
    "bytes"
    "net/http"
)

// Classpath locations are resolved by the server-side JVM
body := []byte(`{
    "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json"
}`)
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(body))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

// Classpath locations are resolved by the server-side JVM
using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""org/mockserver/openapi/openapi_petstore_example.json""
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
// Classpath locations are resolved by the server-side JVM
let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .body(r#"{
        "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json"
    }"#)
    .send()
    .unwrap();
```

**PHP**

```php
// Classpath locations are resolved by the server-side JVM; the PHP client sends the string as-is
$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => 'org/mockserver/openapi/openapi_petstore_example.json',
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

The PHP client sends the location as it is; the server resolves it.

**REST API**

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d '{
    "specUrlOrPayload": "org/mockserver/openapi/openapi_petstore_example.json"
}'
```

<!-- /tabs -->

### Create expectation from an inline json specification

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectation(FileReader.readFileFromClassPathOrPath("org/mockserver/openapi/openapi_petstore_example.json"))
    );
```

**JavaScript**

```javascript
var fs = require('fs');
try {
    var mockServerClient = require('mockserver-client').mockServerClient;
    mockServerClient("localhost", 1080).openAPIExpectation({
        "specUrlOrPayload": fs.readFileSync("/path/to/openapi_petstore_example.json", "utf8")
    }).then(
        function () {
            console.log("expectation created");
        },
        function (error) {
            console.log(error);
        }
    );
} catch (e) {
    console.log('Error:', e.stack);
}
```

**Python**

```python
import json
from mockserver import MockServerClient, OpenAPIExpectation

with open("/path/to/openapi_petstore_example.json") as f:
    spec_content = f.read()

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload=spec_content
))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

spec_content = File.read('/path/to/openapi_petstore_example.json')

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: spec_content
))
```

**Go**

```go
import (
    "bytes"
    "encoding/json"
    "log"
    "net/http"
    "os"
)

specContent, err := os.ReadFile("/path/to/openapi_petstore_example.json")
if err != nil {
    log.Fatal(err)
}

payload, _ := json.Marshal(map[string]string{
    "specUrlOrPayload": string(specContent),
})
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(payload))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;

var specContent = File.ReadAllText("/path/to/openapi_petstore_example.json");
var payload = JsonSerializer.Serialize(new { specUrlOrPayload = specContent });
using var httpClient = new HttpClient();
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(payload, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use std::fs;

let spec_content = fs::read_to_string("/path/to/openapi_petstore_example.json").unwrap();
let payload = serde_json::json!({ "specUrlOrPayload": spec_content });

let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .json(&payload)
    .send()
    .unwrap();
```

**PHP**

```php
$specContent = file_get_contents('/path/to/openapi_petstore_example.json');

$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => $specContent,
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

**REST API**

This tab reads the specification from a file on your disk; replace `/path/to/` with its path.

```bash nocheck
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d "{
    \"specUrlOrPayload\": `cat /path/to/openapi_petstore_example.json`
}"
```

<!-- /tabs -->

### Create expectation from an inline yaml specification

The spec payload can be supplied inline as a **YAML** string instead of JSON — the client call is identical to the
[inline JSON specification](#create-expectation-from-an-inline-json-specification) above; only the spec string changes
from JSON to YAML. The clients that expose a typed OpenAPI method (Java, JavaScript, Python, Ruby) pass the YAML
directly as `specUrlOrPayload`; the remaining clients submit the same YAML as raw JSON via the `PUT /mockserver/openapi`
REST endpoint.

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .upsert(
        openAPIExpectation("---\n" +
            "openapi: 3.0.0\n" +
            "info:\n" +
            "  version: 1.0.0\n" +
            "  title: Swagger Petstore\n" +
            "servers:\n" +
            "  - url: http://petstore.swagger.io/v1\n" +
            "paths:\n" +
            "  /pets:\n" +
            "    get:\n" +
            "      summary: List all pets\n" +
            "      operationId: listPets\n" +
            "      responses:\n" +
            "        '200':\n" +
            "          description: A paged array of pets\n" +
            "          content:\n" +
            "            application/json:\n" +
            "              schema:\n" +
            "                $ref: '#/components/schemas/Pets'\n" +
            "components:\n" +
            "  schemas:\n" +
            "    Pet:\n" +
            "      type: object\n" +
            "      required:\n" +
            "        - id\n" +
            "        - name\n" +
            "      properties:\n" +
            "        id:\n" +
            "          type: integer\n" +
            "          format: int64\n" +
            "        name:\n" +
            "          type: string\n" +
            "    Pets:\n" +
            "      type: array\n" +
            "      items:\n" +
            "        $ref: '#/components/schemas/Pet'\n")
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var spec = `---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        $ref: '#/components/schemas/Pet'
`;
mockServerClient("localhost", 1080).openAPIExpectation({
    "specUrlOrPayload": spec
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver import MockServerClient, OpenAPIExpectation

spec = """---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        $ref: '#/components/schemas/Pet'
"""

client = MockServerClient("localhost", 1080)
client.open_api_expectation(OpenAPIExpectation(
    spec_url_or_payload=spec
))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

spec = <<~YAML
  ---
  openapi: 3.0.0
  info:
    version: 1.0.0
    title: Swagger Petstore
  servers:
    - url: http://petstore.swagger.io/v1
  paths:
    /pets:
      get:
        summary: List all pets
        operationId: listPets
        responses:
          '200':
            description: A paged array of pets
            content:
              application/json:
                schema:
                  $ref: '#/components/schemas/Pets'
  components:
    schemas:
      Pet:
        type: object
        required:
          - id
          - name
        properties:
          id:
            type: integer
            format: int64
          name:
            type: string
      Pets:
        type: array
        items:
          $ref: '#/components/schemas/Pet'
YAML

client = MockServer::Client.new('localhost', 1080)
client.open_api_expectation(OpenAPIExpectation.new(
  spec_url_or_payload: spec
))
```

**Go**

```go
import (
    "bytes"
    "encoding/json"
    "net/http"
)

// Go client submits the inline YAML spec as raw JSON via the REST API
spec := `---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        $ref: '#/components/schemas/Pet'
`
payload, _ := json.Marshal(map[string]string{
    "specUrlOrPayload": spec,
})
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/openapi", bytes.NewReader(payload))
resp, err := http.DefaultClient.Do(req)
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

// .NET client submits the inline YAML spec as raw JSON via the REST API
var spec = @"---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        $ref: '#/components/schemas/Pet'
";
var payload = JsonSerializer.Serialize(new { specUrlOrPayload = spec });
using var httpClient = new HttpClient();
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/openapi",
    new StringContent(payload, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
// Rust client submits the inline YAML spec as raw JSON via the REST API
let spec = r#"---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        $ref: '#/components/schemas/Pet'
"#;
let payload = serde_json::json!({ "specUrlOrPayload": spec });

let client = reqwest::blocking::Client::new();
client.put("http://localhost:1080/mockserver/openapi")
    .header("Content-Type", "application/json")
    .json(&payload)
    .send()
    .unwrap();
```

**PHP**

```php
// PHP client submits the inline YAML spec as raw JSON via the REST API
$spec = <<<YAML
---
openapi: 3.0.0
info:
  version: 1.0.0
  title: Swagger Petstore
servers:
  - url: http://petstore.swagger.io/v1
paths:
  /pets:
    get:
      summary: List all pets
      operationId: listPets
      responses:
        '200':
          description: A paged array of pets
          content:
            application/json:
              schema:
                \$ref: '#/components/schemas/Pets'
components:
  schemas:
    Pet:
      type: object
      required:
        - id
        - name
      properties:
        id:
          type: integer
          format: int64
        name:
          type: string
    Pets:
      type: array
      items:
        \$ref: '#/components/schemas/Pet'
YAML;

$ch = curl_init('http://localhost:1080/mockserver/openapi');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_POSTFIELDS => json_encode([
        'specUrlOrPayload' => $spec,
    ]),
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/openapi" -d '{
    "specUrlOrPayload": "---\nopenapi: 3.0.0\ninfo:\n  version: 1.0.0\n  title: Swagger Petstore\nservers:\n  - url: http://petstore.swagger.io/v1\npaths:\n  /pets:\n    get:\n      summary: List all pets\n      operationId: listPets\n      responses:\n        '\''200'\'':\n          description: A paged array of pets\n          content:\n            application/json:\n              schema:\n                $ref: '\''#/components/schemas/Pets'\''\ncomponents:\n  schemas:\n    Pet:\n      type: object\n      required:\n        - id\n        - name\n      properties:\n        id:\n          type: integer\n          format: int64\n        name:\n          type: string\n    Pets:\n      type: array\n      items:\n        $ref: '\''#/components/schemas/Pet'\''\n"
}'
```

<!-- /tabs -->

For the complete Petstore specification used by the examples on this page, see
[openapi_petstore_example.json](https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json)
in MockServer's repository.

## When a spec has problems

mock-server reads specs as [swagger-parser](https://github.com/swagger-api/swagger-parser), the library MockServer uses,
reads them, and reports what it finds grouped by kind, with the location of each problem:

- **a spec that cannot be read** (a YAML or JSON syntax error, or a file, classpath resource or URL that does not exist)
  is rejected, for example with `400 Bad Request` from `PUT /mockserver/openapi`; a
  syntax error gives the line and column, counted from the first line of the spec file or string
- **a spec that can be read but breaks the OpenAPI rules** (an unresolved `$ref`, a value of the wrong type, a missing
  required field, a repeated operationId, a path that does not start with `/`) is still loaded, and the problems are
  logged as a `WARN` when the spec is loaded, reported by `PUT /mockserver/openapi` (see below) and listed by the
  dashboard's OpenAPI import; the parts with problems may not behave as you expect

Each problem is located by a JSON pointer into the spec, where `~1` stands for `/` and `~0` for `~`, so
`#/paths/~1pets/get/responses/200` is the `200` response of `GET /pets`. The pointer names the nearest object the parser
reports: for a missing field it is the object the field belongs in, and for a parameter it is the `parameters` list. For
common causes, such as a tab used for YAML indentation, an unresolved `$ref` or a list of types in an OpenAPI 3.0
schema, a hint says what to change. For example, a YAML spec indented with a tab is rejected with:

```text
Unable to load API spec, 1 problem found:

  syntax error (1):
    - line 7, column 1: while scanning for the next token
      found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
       in 'reader', line 7, column 1:
          	get:
          ^
      hint: YAML does not allow tabs for indentation: replace each tab with spaces
```

and a spec with a `$ref` to a schema that does not exist loads with this warning:

```text
1 problem found:

  unresolved or mistyped $ref (1):
    - #/paths/~1pets/get/responses/200/content/application~1json/schema/$ref: $ref target #/components/schemas/Missing does not exist
      hint: check that the $ref target exists (names are case-sensitive) and that any referenced file can be read
```

The parser does not check every rule: for example a misspelt schema type such as `type: strin` is not reported.

When a spec loads with problems, the `201 Created` response from `PUT /mockserver/openapi` carries an
`x-mockserver-openapi-load-problems` header with the number of problems. The body stays a list of the created
expectations, so existing clients are unaffected. Add `?includeLoadProblems=true` to get the problems themselves; the
body is then an object holding the expectations and the problems, where `specIndex` is the position of the spec in the
request (counting from 0). Here the spec, sent inline, has the missing `$ref` above:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/openapi?includeLoadProblems=true" -d '{
    "specUrlOrPayload": {
        "openapi": "3.0.0",
        "info": { "title": "Pets", "version": "1.0.0" },
        "paths": {
            "/pets": {
                "get": {
                    "operationId": "listPets",
                    "responses": {
                        "200": {
                            "description": "a list of pets",
                            "content": {
                                "application/json": {
                                    "schema": { "$ref": "#/components/schemas/Missing" }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}'
```

```jsonc
{
  "expectations" : [ ... ],
  "loadProblems" : [ {
    "specIndex" : 0,
    "kind" : "REF",
    "kindLabel" : "unresolved or mistyped $ref",
    "location" : "#/paths/~1pets/get/responses/200/content/application~1json/schema/$ref",
    "description" : "$ref target #/components/schemas/Missing does not exist",
    "hint" : "check that the $ref target exists (names are case-sensitive) and that any referenced file can be read"
  } ]
}
```

The MCP tool `create_expectation_from_openapi` returns the same problems in its `loadProblems` field, at most 50 of
them, with `loadProblemsNotShown` counting any more.

## Incremental / idempotent re-import

Calling `PUT /mockserver/openapi` with a spec you have already imported, from the same URL or file, is safe and
idempotent. mock-server performs an
**incremental sync** rather than duplicating expectations:

- **Updated in place** — operations that already exist are replaced with the latest generated response.
- **New operations added** — operations added to the spec since the last import are created.
- **Removed operations pruned** — expectations for operations that are no longer present in the spec are automatically
  deleted.
- **Other expectations untouched** — manually created expectations and expectations from other specs are never affected.

Incremental sync is scoped by **spec identity**. mock-server assigns each OpenAPI-generated expectation a stable id of
the form `openapi:<specKey>:<operationId>`, where `specKey` is the spec title (lowercased, non-alphanumeric characters
replaced with `_`), an `_`, and 16 hexadecimal characters of the SHA-256 hash of the spec as you gave it (its URL or
file path, or the inline payload); a spec with no title has the hash alone. The id of `listPets` in an inline spec
titled *Pets* is, for example, `openapi:pets_6371efe091ae1a2e:listPets`. Re-importing a spec from the same URL or file
updates exactly those expectations, whatever the file now holds; an inline spec whose text changed, or a spec from
another location, gets a separate namespace of expectations and does not affect the first.

This means you can safely call `PUT /mockserver/openapi` on every test run or CI build — you will always end up with a
consistent set of mock expectations matching the current spec, with no stale duplicates.

## Contract testing against a live service

mock-server can run an OpenAPI specification as a set of contract tests against a real, running service. For each
operation in the spec, mock-server builds a representative example request (using path, query, header, and body examples
from the spec), sends it to the target service, and validates the response against the spec. This is useful for
confirming that a deployed service still conforms to the contract its consumers rely on.

Submit the request to the `PUT /mockserver/contractTest` endpoint with a JSON body containing:

- `spec` — required; a URL, file path, or inline JSON/YAML OpenAPI specification (the alias `specUrlOrPayload` is also
  accepted)
- `baseUrl` — required; the base URL of the service under test, e.g. `http://localhost:8080` (a path prefix in the base
  URL is prepended to each operation path)
- `operationId` — optional; restricts the run to a single operation

For example, to test the Petstore specification used on this page against a service at `http://localhost:1080` (here
this server itself, answering `/pets` with a list of one pet):

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": { "path": "/pets" },
    "httpResponse": { "body": { "json": [ { "id": 1, "name": "Rex" } ] } }
}'
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/contractTest" -d '{
    "spec": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "baseUrl": "http://localhost:1080"
}'
```

mock-server returns HTTP 200 with a structured pass/fail-per-operation report. `createPets` fails here, because the
expectation answers `POST /pets` with the list too, where the spec expects one pet; `showPetById` and `somePath` get the
`404` their `default` responses allow:

```json
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 4,
  "passed" : 3,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "operationId" : "listPets",
    "method" : "GET",
    "path" : "/pets",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createPets",
    "method" : "POST",
    "path" : "/pets",
    "statusCodeReceived" : 200,
    "passed" : false,
    "validationErrors" : [ "response body validation error: 1 error:\n - $: array found, object expected" ]
  }, {
    "operationId" : "showPetById",
    "method" : "GET",
    "path" : "/pets/{petId}",
    "statusCodeReceived" : 404,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "somePath",
    "method" : "GET",
    "path" : "/some/path",
    "statusCodeReceived" : 404,
    "passed" : true,
    "validationErrors" : [ ]
  } ]
}
```

Each result reports the operation tested, the status code received, whether the response conformed to the spec, and any
validation errors. The target host is subject to the same SSRF protection as the forward and replay paths — see
`forwardProxyBlockPrivateNetworks`.

## OpenAPI callbacks (webhooks)

When an OpenAPI specification includes [**callbacks**](https://swagger.io/docs/specification/callbacks/) on an
operation, mock-server automatically generates webhook expectations that send HTTP requests to the callback URLs after
the main response is returned. This allows you to simulate webhook-style interactions where an API notifies the client
asynchronously after processing a request.

The callback URL, method, and request body are derived from the OpenAPI callback definition. OpenAPI **runtime
expressions** (such as `{$request.body#/callbackUrl}`) are resolved at callback fire-time using values from the
triggering request. Supported expressions:

- `{$request.body#/<json-pointer>}` — extracts a value from the triggering request body using a JSON Pointer
- `{$request.query.<name>}` — query parameter value from the triggering request
- `{$request.header.<name>}` — header value from the triggering request
- `{$request.path.<name>}` — path parameter value (best-effort)
- `{$request.method}` — HTTP method of the triggering request
- `{$url}` — reconstructed URL of the triggering request

Expressions that cannot be resolved (unknown format, missing values) are replaced with an empty string. Response-based
expressions (`{$response.body#/...}`) are not currently supported because the response is not available at after-action
dispatch time.

For example, given the following OpenAPI specification with a callback:

```yaml
paths:
  /subscribe:
    post:
      operationId: createSubscription
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                callbackUrl:
                  type: string
                  format: uri
      responses:
        '201':
          description: Subscription created
          content:
            application/json:
              schema:
                type: object
                properties:
                  id:
                    type: string
      callbacks:
        onEvent:
          '{$request.body#/callbackUrl}':
            post:
              requestBody:
                content:
                  application/json:
                    schema:
                      type: object
                      properties:
                        event:
                          type: string
                        subscriptionId:
                          type: string
              responses:
                '200':
                  description: Callback acknowledged
```

mock-server will create:

1. An expectation matching `POST /subscribe` that returns a `201` response with an auto-generated body
2. An after-action (webhook) that sends a `POST` request to the callback URL with an auto-generated request body based
   on the callback schema

This feature works automatically when loading OpenAPI specifications via any method (REST API, Java client, initializer
file, or classpath). No additional configuration is required.

## Generate expectations from WSDL (SOAP)

mock-server supports **WSDL 1.1** documents for generating SOAP mock expectations. Submitting a WSDL to the `PUT
/mockserver/wsdl` endpoint causes mock-server to create one expectation per SOAP operation found across all service/port
bindings in the document.

Both **SOAP 1.1** and **SOAP 1.2** bindings are supported. Each generated expectation:

- **Matches** `POST` requests to the path derived from the `soap:address` (or `soap12:address`) `location` attribute in
  the WSDL, plus one of:
  - the `SOAPAction` header (SOAP 1.1), when a `soapAction` is declared on the binding operation;
  - the `action` parameter in the `content-type` header (SOAP 1.2), when a `soapAction` is declared;
  - or an XPath body check on the operation element local-name (fallback when no SOAP action is declared in the WSDL).
- **Responds** with HTTP 200 and a skeleton SOAP envelope containing an empty `<{Operation}Response/>` element in the
  WSDL target namespace.

The WSDL document is parsed with XXE protections (DOCTYPE and external entity resolution disabled), so importing an
untrusted WSDL cannot trigger an XML External Entity (XXE) attack.

Unlike OpenAPI, WSDL import has no dedicated typed client method — all language clients submit the raw WSDL XML directly
to the REST endpoint `PUT /mockserver/wsdl`. mock-server returns HTTP 201 with the created expectations as JSON.

For example, given this minimal WSDL for a `WeatherService`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>
```

mock-server generates an expectation that matches `POST /ws/weather` with `SOAPAction: "http://example.com/GetWeather"`
and returns a skeleton SOAP response:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <GetWeatherResponse xmlns="http://example.com/weather"/>
  </soapenv:Body>
</soapenv:Envelope>
```

### Generate expectations from a WSDL file

<!-- tabs -->

**Java**

```java
// The Java client has no dedicated WSDL method; use an HTTP client to call the REST endpoint directly
import java.nio.file.Files;
import java.nio.file.Paths;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

byte[] wsdlBytes = Files.readAllBytes(Paths.get("/path/to/my-service.wsdl"));
HttpClient httpClient = HttpClient.newHttpClient();
HttpRequest request = HttpRequest.newBuilder()
    .uri(URI.create("http://localhost:1080/mockserver/wsdl"))
    .header("Content-Type", "text/xml")
    .PUT(HttpRequest.BodyPublishers.ofByteArray(wsdlBytes))
    .build();
HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
// response.statusCode() == 201; response.body() contains the generated expectations as JSON
```

**JavaScript**

```javascript
const fs = require('fs');
const fetch = require('node-fetch'); // or use the built-in fetch in Node 18+

const wsdl = fs.readFileSync('/path/to/my-service.wsdl', 'utf8');
const response = await fetch('http://localhost:1080/mockserver/wsdl', {
    method: 'PUT',
    headers: { 'Content-Type': 'text/xml' },
    body: wsdl,
});
// response.status === 201; response.json() returns the generated expectations
```

**Python**

```python
import requests

with open('/path/to/my-service.wsdl', 'rb') as f:
    wsdl = f.read()

response = requests.put(
    'http://localhost:1080/mockserver/wsdl',
    data=wsdl,
    headers={'Content-Type': 'text/xml'},
)
# response.status_code == 201; response.json() returns the generated expectations
```

**Ruby**

```ruby
require 'net/http'

wsdl = File.read('/path/to/my-service.wsdl')
uri  = URI('http://localhost:1080/mockserver/wsdl')
http = Net::HTTP.new(uri.host, uri.port)
request = Net::HTTP::Put.new(uri.path, 'Content-Type' => 'text/xml')
request.body = wsdl
response = http.request(request)
# response.code == '201'; JSON.parse(response.body) returns the generated expectations
```

**Go**

```go
import (
    "bytes"
    "log"
    "net/http"
    "os"
)

wsdl, err := os.ReadFile("/path/to/my-service.wsdl")
if err != nil {
    log.Fatal(err)
}
req, _ := http.NewRequest("PUT", "http://localhost:1080/mockserver/wsdl", bytes.NewReader(wsdl))
req.Header.Set("Content-Type", "text/xml")
resp, err := http.DefaultClient.Do(req)
// resp.StatusCode == 201; decode resp.Body as JSON to read the generated expectations
```

**.NET**

```csharp
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;

var wsdl = File.ReadAllBytes("/path/to/my-service.wsdl");
using var httpClient = new HttpClient();
var content = new ByteArrayContent(wsdl);
content.Headers.ContentType = new MediaTypeHeaderValue("text/xml");
var response = await httpClient.PutAsync("http://localhost:1080/mockserver/wsdl", content);
// response.StatusCode == HttpStatusCode.Created (201)
// await response.Content.ReadAsStringAsync() returns the generated expectations as JSON
```

**Rust**

```rust
let wsdl = std::fs::read("/path/to/my-service.wsdl").unwrap();
let client = reqwest::blocking::Client::new();
let response = client.put("http://localhost:1080/mockserver/wsdl")
    .header("Content-Type", "text/xml")
    .body(wsdl)
    .send()
    .unwrap();
// response.status() == 201; response.text() contains the generated expectations as JSON
```

**PHP**

```php
$wsdl = file_get_contents('/path/to/my-service.wsdl');

$ch = curl_init('http://localhost:1080/mockserver/wsdl');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER    => ['Content-Type: text/xml'],
    CURLOPT_POSTFIELDS    => $wsdl,
    CURLOPT_RETURNTRANSFER => true,
]);
$result = curl_exec($ch);
$info   = curl_getinfo($ch);
curl_close($ch);
// $info['http_code'] == 201; $result contains the generated expectations as JSON
```

**REST API**

<!-- example-setup
cat > my-service.wsdl <<'WSDL'
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>
WSDL
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/wsdl" \
  -H "Content-Type: text/xml" \
  --data-binary @my-service.wsdl
```

The request body must be a raw WSDL 1.1 XML document. mock-server returns `201 Created` with the generated expectations
as JSON.

<!-- /tabs -->

### Generate expectations from an inline WSDL string

Each client exposes a typed `wsdlExpectation(wsdl)` method (`wsdl_expectation` in Python and Ruby, `WsdlExpectation` in
Go and .NET) that takes the WSDL XML, submits it to the `PUT /mockserver/wsdl` endpoint with `Content-Type: text/xml`,
and returns the generated (upserted) expectations. The only difference from the WSDL file example above is that the WSDL
is held as an inline string rather than read from a file.

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

String wsdl = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    + "<definitions xmlns=\"http://schemas.xmlsoap.org/wsdl/\"\n"
    + "             xmlns:soap=\"http://schemas.xmlsoap.org/wsdl/soap/\"\n"
    + "             xmlns:tns=\"http://example.com/weather\"\n"
    + "             targetNamespace=\"http://example.com/weather\"\n"
    + "             name=\"WeatherService\">\n"
    + "  <message name=\"GetWeatherRequest\"/>\n"
    + "  <message name=\"GetWeatherResponse\"/>\n"
    + "  <portType name=\"WeatherPortType\">\n"
    + "    <operation name=\"GetWeather\">\n"
    + "      <input message=\"tns:GetWeatherRequest\"/>\n"
    + "      <output message=\"tns:GetWeatherResponse\"/>\n"
    + "    </operation>\n"
    + "  </portType>\n"
    + "  <binding name=\"WeatherBinding\" type=\"tns:WeatherPortType\">\n"
    + "    <soap:binding style=\"document\" transport=\"http://schemas.xmlsoap.org/soap/http\"/>\n"
    + "    <operation name=\"GetWeather\">\n"
    + "      <soap:operation soapAction=\"http://example.com/GetWeather\"/>\n"
    + "      <input><soap:body use=\"literal\"/></input>\n"
    + "      <output><soap:body use=\"literal\"/></output>\n"
    + "    </operation>\n"
    + "  </binding>\n"
    + "  <service name=\"WeatherService\">\n"
    + "    <port name=\"WeatherPort\" binding=\"tns:WeatherBinding\">\n"
    + "      <soap:address location=\"http://localhost/ws/weather\"/>\n"
    + "    </port>\n"
    + "  </service>\n"
    + "</definitions>";
Expectation[] expectations = new MockServerClient("localhost", 1080)
    .wsdlExpectation(wsdl);
// expectations contains the generated (upserted) expectations
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

const wsdl = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>`;
mockServerClient("localhost", 1080)
    .wsdlExpectation(wsdl)
    .then(function (expectations) {
        console.log("created " + expectations.length + " expectations");
    });
```

**Python**

```python
from mockserver.client import MockServerClient

wsdl = """<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>"""

client = MockServerClient("localhost", 1080)
expectations = client.wsdl_expectation(wsdl)
# expectations is the list of generated (upserted) expectations
```

**Ruby**

```ruby
require 'mockserver-client'

wsdl = <<~XML
  <?xml version="1.0" encoding="UTF-8"?>
  <definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
               xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
               xmlns:tns="http://example.com/weather"
               targetNamespace="http://example.com/weather"
               name="WeatherService">
    <message name="GetWeatherRequest"/>
    <message name="GetWeatherResponse"/>
    <portType name="WeatherPortType">
      <operation name="GetWeather">
        <input message="tns:GetWeatherRequest"/>
        <output message="tns:GetWeatherResponse"/>
      </operation>
    </portType>
    <binding name="WeatherBinding" type="tns:WeatherPortType">
      <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
      <operation name="GetWeather">
        <soap:operation soapAction="http://example.com/GetWeather"/>
        <input><soap:body use="literal"/></input>
        <output><soap:body use="literal"/></output>
      </operation>
    </binding>
    <service name="WeatherService">
      <port name="WeatherPort" binding="tns:WeatherBinding">
        <soap:address location="http://localhost/ws/weather"/>
      </port>
    </service>
  </definitions>
XML

client = MockServer::Client.new('localhost', 1080)
expectations = client.wsdl_expectation(wsdl)
# expectations is the array of generated (upserted) expectations
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

wsdl := `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>`
client := mockserver.New("localhost", 1080)
expectations, err := client.WsdlExpectation(wsdl)
// expectations holds the generated (upserted) expectations
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

var wsdl = @"<?xml version=""1.0"" encoding=""UTF-8""?>
<definitions xmlns=""http://schemas.xmlsoap.org/wsdl/""
             xmlns:soap=""http://schemas.xmlsoap.org/wsdl/soap/""
             xmlns:tns=""http://example.com/weather""
             targetNamespace=""http://example.com/weather""
             name=""WeatherService"">
  <message name=""GetWeatherRequest""/>
  <message name=""GetWeatherResponse""/>
  <portType name=""WeatherPortType"">
    <operation name=""GetWeather"">
      <input message=""tns:GetWeatherRequest""/>
      <output message=""tns:GetWeatherResponse""/>
    </operation>
  </portType>
  <binding name=""WeatherBinding"" type=""tns:WeatherPortType"">
    <soap:binding style=""document"" transport=""http://schemas.xmlsoap.org/soap/http""/>
    <operation name=""GetWeather"">
      <soap:operation soapAction=""http://example.com/GetWeather""/>
      <input><soap:body use=""literal""/></input>
      <output><soap:body use=""literal""/></output>
    </operation>
  </binding>
  <service name=""WeatherService"">
    <port name=""WeatherPort"" binding=""tns:WeatherBinding"">
      <soap:address location=""http://localhost/ws/weather""/>
    </port>
  </service>
</definitions>";
using var client = new MockServerClient("localhost", 1080);
var expectations = client.WsdlExpectation(wsdl);
// expectations is the List<Expectation> of generated (upserted) expectations
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let wsdl = r#"<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>"#;
let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let expectations = client.wsdl_expectation(wsdl).unwrap();
// expectations is the Vec<Expectation> of generated (upserted) expectations
```

**PHP**

```php
use MockServer\MockServerClient;

$wsdl = <<<XML
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>
XML;

$client = new MockServerClient('localhost', 1080);
$expectations = $client->wsdlExpectation($wsdl);
// $expectations is the array of generated (upserted) expectations
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/wsdl" \
  -H "Content-Type: text/xml" \
  -d '<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/weather"
             targetNamespace="http://example.com/weather"
             name="WeatherService">
  <message name="GetWeatherRequest"/>
  <message name="GetWeatherResponse"/>
  <portType name="WeatherPortType">
    <operation name="GetWeather">
      <input message="tns:GetWeatherRequest"/>
      <output message="tns:GetWeatherResponse"/>
    </operation>
  </portType>
  <binding name="WeatherBinding" type="tns:WeatherPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetWeather">
      <soap:operation soapAction="http://example.com/GetWeather"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="WeatherService">
    <port name="WeatherPort" binding="tns:WeatherBinding">
      <soap:address location="http://localhost/ws/weather"/>
    </port>
  </service>
</definitions>'
```

Pass the full WSDL XML as the request body with `Content-Type: text/xml`.

<!-- /tabs -->

## Related pages / next steps

- [Initialize Expectations from an OpenAPI
  file](initializing-expectations.md#load-expectations-from-an-openapi-specification) — load a spec
  automatically when mock-server starts
- [Importing Expectations](importing-expectations.md) — import expectations from HAR, Postman, and Pact files
- Verify Requests ([Verification](verification.md)) — use an OpenAPI spec as a request matcher to verify requests and request sequences

---

*Derived from MockServer's documentation, [OpenAPI & WSDL](https://www.mock-server.com/mock_server/using_openapi.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
