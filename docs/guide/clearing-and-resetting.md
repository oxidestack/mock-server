# Clearing and resetting

mock-server has the following internal state:

- **recorded requests**
- **active expectations**
- **recorded expectations**
- **logs**

State can be **cleared** from mock-server selectively:

- use **type** to select which type of state to clear, supported values are: all, log, expectations
- use a [**request matcher**](request-matchers.md) to clear matching items
- use an **expectation id** to clear matching items

**What each `type` affects:** the `type` parameter is important for memory management. expectations clears *only* the
configured expectations — it does **not** clear the recorded request / event log. On a long-running instance the request
log grows with every request, so clearing expectations alone will not free that memory. To free memory held by
accumulated log entries, use log or all, or perform a full [reset](#reset-everything) with `PUT
/mockserver/reset`.

| Operation | Expectations | Request / event log |
| --- | --- | --- |
| `clear?type=expectations` | cleared | kept |
| `clear?type=log` | kept | cleared |
| `clear?type=all` (the default when `type` is omitted) | cleared | cleared |
| `PUT /mockserver/reset` | cleared | cleared |

**Note:** a request matcher or expectation id narrows clearing to matching items; `reset` always clears everything and
ignores any matcher. An empty request matcher (`request()` or `{}`) narrows nothing: it clears everything of the chosen
type, including DNS, binary and `not(...)` expectations, just like an empty body.

**How clearing works:** when logLevel ([Logging and debugging](debugging.md)) is INFO or lower (the default), cleared log entries are
*soft-deleted* rather than physically removed. This means:

- **Verification works correctly** — the verify ([Verification](verification.md)) endpoint ignores cleared entries, so verifying a
  request after clearing will behave as if the logs were fully removed
- **Retrieve works correctly** — the retrieve endpoint for requests, recorded expectations, and log messages filters out
  cleared entries
- **UI may still show cleared entries** — the [Dashboard](dashboard.md) can display soft-deleted entries (marked as deleted) to help
  debug issues

If you want cleared log entries to be physically removed from memory, set the log level to WARN or higher.

## Clear all recorded requests and logs

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request(),
    ClearType.LOG
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({}, 'LOG')
  .then(
    function () {
      console.log("cleared recorded requests and logs that matches request matcher");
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
client.clear(clear_type="LOG")
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear(type: 'LOG')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Clear(nil, mockserver.ClearLog)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.Clear(type: "LOG");
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, ClearType};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(None, Some(ClearType::Log)).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->clear(null, 'LOG');
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=log"
```

<!-- /tabs -->

## Clear everything that matches request properties matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request()
        .withPath("/some/path")
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({
    'path': '/some/path'
  })
  .then(
    function () {
      console.log("cleared state that matches request matcher");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
client.clear(
    HttpRequest.request("/some/path")
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear(
    MockServer::HttpRequest.new(path: '/some/path')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Clear(
    mockserver.Request().Path("/some/path"),
    mockserver.ClearAll,
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Clear(
    HttpRequest.Request().WithPath("/some/path")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(
    Some(&HttpRequest::new().path("/some/path")),
    None,
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->clear(
    HttpRequest::request()
        ->path('/some/path')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

## Clear everything that matches openapi request matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    openAPI(
        "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "showPetById"
    )
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .clear({
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    })
    .then(
        function () {
            console.log("cleared state that matches request matcher");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```python
import json
import urllib.request

body = json.dumps({
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
})
req = urllib.request.Request(
    "http://localhost:1080/mockserver/clear",
    data=body.encode("utf-8"),
    method="PUT",
    headers={"Content-Type": "application/json"},
)
urllib.request.urlopen(req)
```

**Ruby**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```ruby
require 'net/http'
require 'json'

uri = URI('http://localhost:1080/mockserver/clear')
body = JSON.generate({
    'specUrlOrPayload' => 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
    'operationId' => 'showPetById'
})
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = body
Net::HTTP.start(uri.host, uri.port) { |http| http.request(request) }
```

**Go**

The typed `Clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```go
import (
    "net/http"
    "strings"
)

body := `{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}`
req, _ := http.NewRequest("PUT",
    "http://localhost:1080/mockserver/clear",
    strings.NewReader(body))
req.Header.Set("Content-Type", "application/json")
http.DefaultClient.Do(req)
```

**.NET**

The typed `Clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"",
    ""operationId"": ""showPetById""
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/clear",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}"#;
client.put("http://localhost:1080/mockserver/clear")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```php
$json = <<<'JSON'
{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/clear');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear" -d '{
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    }'
```

<!-- /tabs -->

## Clear everything that matches expectation id

An expectation id that no expectation has is answered `400` (`No expectation found with id …`).

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559",
    "httpRequest": { "path": "/some/path" },
    "httpResponse": { "body": "some_response_body" }
}'
-->

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080)
    .clear("31e4ca35-66c6-4645-afeb-6e66c4ca0559");
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .clearById("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
    .then(
        function () {
            console.log("cleared state that matches expectation id");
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
client.clear_by_id("31e4ca35-66c6-4645-afeb-6e66c4ca0559")
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear_by_id('31e4ca35-66c6-4645-afeb-6e66c4ca0559')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.ClearByID("31e4ca35-66c6-4645-afeb-6e66c4ca0559", mockserver.ClearAll)
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.ClearById("31e4ca35-66c6-4645-afeb-6e66c4ca0559");
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear_by_id("31e4ca35-66c6-4645-afeb-6e66c4ca0559", None).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->clearById('31e4ca35-66c6-4645-afeb-6e66c4ca0559');
```

**REST API**

```bash
curl -X PUT "http://localhost:1080/mockserver/clear" -d '{
    "id": "31e4ca35-66c6-4645-afeb-6e66c4ca0559"
}'
```

<!-- /tabs -->

## Clear recorded requests and logs that matches request properties matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request()
        .withPath("/some/path"),
    ClearType.LOG
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({
    'path': '/some/path'
  }, 'LOG')
  .then(
    function () {
      console.log("cleared recorded requests and logs that matches request matcher");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
client.clear(
    HttpRequest.request("/some/path"),
    clear_type="LOG"
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear(
    MockServer::HttpRequest.new(path: '/some/path'),
    type: 'LOG'
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Clear(
    mockserver.Request().Path("/some/path"),
    mockserver.ClearLog,
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Clear(
    HttpRequest.Request().WithPath("/some/path"),
    "LOG"
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, ClearType};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(
    Some(&HttpRequest::new().path("/some/path")),
    Some(ClearType::Log),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->clear(
    HttpRequest::request()
        ->path('/some/path'),
    'LOG'
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=log" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

## Clear recorded requests and logs that matches openapi request matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    openAPI(
        "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "showPetById"
    ),
    ClearType.LOG
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
    .clear({
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    }, 'LOG')
    .then(
        function () {
            console.log("cleared state that matches request matcher");
        },
        function (error) {
            console.log(error);
        }
    );
```

**Python**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```python
import json
import urllib.request

body = json.dumps({
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
})
req = urllib.request.Request(
    "http://localhost:1080/mockserver/clear?type=log",
    data=body.encode("utf-8"),
    method="PUT",
    headers={"Content-Type": "application/json"},
)
urllib.request.urlopen(req)
```

**Ruby**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```ruby
require 'net/http'
require 'json'

uri = URI('http://localhost:1080/mockserver/clear?type=log')
body = JSON.generate({
    'specUrlOrPayload' => 'https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json',
    'operationId' => 'showPetById'
})
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = body
Net::HTTP.start(uri.host, uri.port) { |http| http.request(request) }
```

**Go**

The typed `Clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```go
import (
    "net/http"
    "strings"
)

body := `{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}`
req, _ := http.NewRequest("PUT",
    "http://localhost:1080/mockserver/clear?type=log",
    strings.NewReader(body))
req.Header.Set("Content-Type", "application/json")
http.DefaultClient.Do(req)
```

**.NET**

The typed `Clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""specUrlOrPayload"": ""https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json"",
    ""operationId"": ""showPetById""
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/clear?type=log",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}"#;
client.put("http://localhost:1080/mockserver/clear?type=log")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

The typed `clear` method takes a request matcher; to clear by an OpenAPI matcher send the JSON body to the control-plane
endpoint directly.

```php
$json = <<<'JSON'
{
    "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
    "operationId": "showPetById"
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/clear?type=log');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=log" -d '{
        "specUrlOrPayload": "https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver/mockserver-integration-testing/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json",
        "operationId": "showPetById"
    }'
```

<!-- /tabs -->

## Clear expectations that matches request matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request()
        .withPath("/some/path"),
    ClearType.EXPECTATIONS
);
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({
    'path': '/some/path'
  }, 'EXPECTATIONS')
  .then(
    function () {
      console.log("cleared expectations that matches request matcher");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest

client = MockServerClient("localhost", 1080)
client.clear(
    HttpRequest.request("/some/path"),
    clear_type="EXPECTATIONS"
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear(
    MockServer::HttpRequest.new(path: '/some/path'),
    type: 'EXPECTATIONS'
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Clear(
    mockserver.Request().Path("/some/path"),
    mockserver.ClearExpectations,
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Clear(
    HttpRequest.Request().WithPath("/some/path"),
    "EXPECTATIONS"
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, ClearType};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(
    Some(&HttpRequest::new().path("/some/path")),
    Some(ClearType::Expectations),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->clear(
    HttpRequest::request()
        ->path('/some/path'),
    'EXPECTATIONS'
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=expectations" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

The server can be **reset** completely, as follows:

## Reset everything

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).reset();
```

**JavaScript: mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .reset()
  .then(
    function () {
      console.log("reset all state");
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
client.reset()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.reset
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.Reset()
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.Reset();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.reset().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->reset();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/reset"
```

<!-- /tabs -->

## Clearing by namespace (multi-tenancy)

When multiple teams or test suites share one server, expectations can be scoped to a **namespace** (tenant)
so each owner can clean up only its own expectations without disturbing anyone else's. An expectation with no namespace
(the default) is **global** and is matched regardless of any request namespace.

Add `?namespace=<name>` to `PUT /mockserver/clear` to clear only that namespace's expectations (the event log is not
namespaced, so it is left untouched even with `type=all`). The namespace can also be supplied as a header instead of the
query parameter — see
[`matchNamespaceHeader`](configuration.md) — the
query parameter takes precedence when both are present.

### Clear only one namespace's expectations

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clearByNamespace("team-checkout");
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=expectations&namespace=team-checkout"
```

Or with the configured namespace header instead of the query parameter:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=expectations" \
  -H "X-MockServer-Namespace: team-checkout"
```

<!-- /tabs -->

To create an expectation scoped to a namespace in the first place, see
[`withNamespace(...)`](creating-expectations.md#share-one-server-between-teams-namespaces) on the Java client.

## Clearing by metadata or unused expectations

You can clear only the expectations whose [metadata](creating-expectations.md#label-expectations-metadata)
matches, or only the expectations that have **never matched a request**, for example to remove mocks a test suite no
longer uses. Like a namespace clear, these remove expectations only and leave the event log untouched, even with
`type=all`.

Add these query parameters to `PUT /mockserver/clear`:

- `metadataKey=<key>`: the expectation's metadata has this key. Add `metadataValue=<value>` to also require the value.
  The value matches a stored text equal to it, or a stored JSON value equal to it read as JSON: `metadataValue=42`
  matches both the number 42 and the text "42", and `metadataValue=%22team-a%22` also matches the text team-a.
- `metadataJsonPath=<JSONPath>`: the JSONPath, applied to the metadata object, selects something, for example
  `$.tags[?(@ == 'smoke')]`.
- `unmatched=true`: the expectation has not matched any request since it was created or last changed. Each server keeps
  its own count.

When you combine these with each other, with `namespace`, or with a request matcher or expectation id in the body, an
expectation is cleared only if it matches all of them.

To protect you from clearing everything by mistake, an empty value (for example `metadataKey=` when a script variable is
unset), or `unmatched=false` on its own, is rejected with `400 Bad Request` and nothing is cleared. Parameter names are
not case-sensitive. A parameter given twice, or one whose name starts with `metadata` or `unmatched` but is not one of
the parameters above (such as `metadata_key`), is also rejected. Any other unknown parameter is ignored, as on every
mock-server endpoint, so check the spelling before you clear: a misspelling such as `metaKey=owner` is ignored and the
clear is not filtered. Values are used exactly as given, so a value starting with `!` or `?` is not treated as a "not"
or "optional" matcher.

URL-encode every value: send `%` as `%25`, `+` as `%2B` (a plain `+` means a space), `&` as `%26` and `#` as `%23` (HTTP
clients drop everything from a plain `#`, so `metadataKey=env#prod` would be sent as `metadataKey=env`). With curl, `-G
--data-urlencode` does this for you. A query string that cannot be decoded, such as `metadataValue=100%`, is rejected
with `400` and nothing is cleared. So is an empty `namespace=` on clear.

### Clear expectations by metadata

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clearByMetadata("owner", "team-checkout");
```

To clear every expectation that has a key, whatever its value, use `clearByMetadataKey("owner")`. A null value is
refused rather than read as "any value".

Or with a JSONPath on the metadata:

```java
new MockServerClient("localhost", 1080).clear(
    null,
    ExpectationFilter.expectationFilter().withMetadataJsonPath("$.tags[?(@ == 'smoke')]")
);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).clearByMetadata("owner", "team-checkout");
// any value for the key: clearByMetadataKey("owner")
```

**Python**

```python
from mockserver.client import MockServerClient

client = MockServerClient("localhost", 1080)
client.clear_by_metadata("owner", "team-checkout")
# any value for the key: client.clear_by_metadata_key("owner")
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.clear_by_metadata('owner', 'team-checkout')
# any value for the key: client.clear_by_metadata_key('owner')
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.ClearByMetadata("owner", "team-checkout")
// any value for the key: client.ClearByMetadataKey("owner")
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.ClearByMetadata("owner", "team-checkout");
// any value for the key: client.ClearByMetadataKey("owner");
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear_by_metadata("owner", "team-checkout").unwrap();
// any value for the key: client.clear_by_metadata_key("owner")
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->clearByMetadata('owner', 'team-checkout');
// any value for the key: $client->clearByMetadataKey('owner');
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=expectations&metadataKey=owner&metadataValue=team-checkout"
```

With a JSONPath, let curl encode it:

```bash
curl -v -X PUT -G "http://localhost:1080/mockserver/clear" \
  --data-urlencode "type=expectations" \
  --data-urlencode "metadataJsonPath=$.tags[?(@ == 'smoke')]"
```

<!-- /tabs -->

### Clear expectations that have never matched

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clearUnmatchedExpectations();
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).clearUnmatchedExpectations();
```

**Python**

```python
from mockserver.client import MockServerClient

MockServerClient("localhost", 1080).clear_unmatched_expectations()
```

**Ruby**

```ruby
require 'mockserver-client'

MockServer::Client.new('localhost', 1080).clear_unmatched_expectations
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

err := mockserver.New("localhost", 1080).ClearUnmatchedExpectations()
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.ClearUnmatchedExpectations();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear_unmatched_expectations().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

(new MockServerClient('localhost', 1080))->clearUnmatchedExpectations();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=expectations&unmatched=true"
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [Clearing & Resetting](https://www.mock-server.com/mock_server/clearing_and_resetting.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
