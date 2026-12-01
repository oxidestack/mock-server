# Running tests in parallel

To run tests in parallel with completely isolated data, give each test a unique value and put that value in every
request matcher of that test's expectations. Expectations one test creates then never match another test's requests,
which keeps the tests isolated without needing a separate server for each.

For example, if each test generates a unique value (a UUID, say) for a `sessionId` cookie or a `correlationId` header,
that cookie or header can be named in each expectation's request matcher, so only requests carrying that value can
match the expectations made with it.

**Note:** the drawback of this approach is that the logs are harder to read, because they hold many expectation match
failures. Either run a separate server per test, or run tests in series and clear all expectations before each test
([Clearing and resetting](clearing-and-resetting.md)).

**Cleaner isolation — separate instances:** the simplest way to get complete isolation between parallel tests is to run
a **separate mock-server instance per test** (a different port, or a separate container). Each test then owns its own
expectations and event log, so there is no cross-test interference and no need to thread a unique value through every
matcher. The unique-value technique above is the right choice only when sharing a single instance is unavoidable.

For the full set of recommendations — including how the shared event log behaves under load and how to avoid
intermittent failures — see [Verification](verification.md#how-verification-works), *Important notes for parallel
testing*. The [API reference](api.md) lists the endpoints the REST API examples use.

## Create expectation with a unique sessionId per test

<!-- tabs -->

**Java**

```java
String sessionId = UUID.randomUUID().toString();

new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("GET")
            .withPath("/somePath")
            .withCookies(
                cookie("sessionId", sessionId)
            )
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("{ \"name\": \"value\" }")
    );
```

The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.Cookie.cookie;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
```

**JavaScript**

```javascript
function guid() {
    function s4() {
        return Math.floor((1 + Math.random()) * 0x10000)
            .toString(16)
            .substring(1);
    }
    return s4() + s4() + '-' + s4() + '-' + s4() + '-' +
        s4() + '-' + s4() + s4() + s4();
}

var sessionId = guid();

mockServerClient("localhost", 1080)
    .mockAnyResponse({
        'httpRequest': {
            'method': 'GET',
            'path': '/somePath',
            "cookies": {
                "sessionId": sessionId
            }
        },
        'httpResponse': {
            'statusCode': 200,
            'body': JSON.stringify({name: 'value'})
        }
    })
    .then(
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
import uuid
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, HttpResponse

session_id = str(uuid.uuid4())

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="GET",
        path="/somePath"
    ).with_cookie("sessionId", session_id)
).respond(
    HttpResponse.response(body='{ "name": "value" }', status_code=200)
)
```

**Ruby**

```ruby
require 'securerandom'
require 'mockserver-client'

session_id = SecureRandom.uuid

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.new(
        method: 'GET',
        path: '/somePath',
        cookies: [MockServer::KeyToMultiValue.new(
            name: 'sessionId', values: [session_id]
        )]
    )
).respond(
    MockServer::HttpResponse.new(
        status_code: 200,
        body: '{ "name": "value" }'
    )
)
```

**Go**

```go
import (
    "crypto/rand"
    "fmt"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

random := make([]byte, 16)
rand.Read(random)
sessionId := fmt.Sprintf("%x", random)

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().
        Method("GET").
        Path("/somePath").
        Cookie("sessionId", sessionId),
).Respond(
    mockserver.Response().
        StatusCode(200).
        Body(`{ "name": "value" }`),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

var sessionId = Guid.NewGuid().ToString();

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request()
        .WithMethod("GET")
        .WithPath("/somePath")
        .WithCookieMatcher("sessionId", sessionId)
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithBody("{ \"name\": \"value\" }")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};
use uuid::Uuid;

let session_id = Uuid::new_v4().to_string();

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(
    HttpRequest::new()
        .method("GET")
        .path("/somePath")
        .cookie("sessionId", &session_id)
).respond(
    HttpResponse::new()
        .status_code(200)
        .body("{ \"name\": \"value\" }")
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$sessionId = bin2hex(random_bytes(16));

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()
        ->method('GET')
        ->path('/somePath')
        ->cookie('sessionId', $sessionId)
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->body('{ "name": "value" }')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "method" : "GET",
    "path" : "/somePath",
    "cookies" : {
      "sessionId" : "1e2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d"
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "body" : "{ \"name\": \"value\" }"
  }
}'
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [Running Tests In Parallel](https://www.mock-server.com/mock_server/running_tests_in_parallel.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
