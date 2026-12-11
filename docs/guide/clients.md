# Clients

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/clients.md) · [中文](../i18n/zh/guide/clients.md) · [Español](../i18n/es/guide/clients.md)
<!-- languages:end -->

Your tests set up expectations and check what was sent through the server's **control plane**, the REST API under
`/mockserver/` on port `1080`. You can call it with any HTTP client, or use a client library that wraps it in your
test language: there is one for Java, JavaScript, Python, Ruby, Go, .NET, Rust and PHP. This page says where to get
each library, how to point it at this server, and what each call is called in each language.

```mermaid
flowchart LR
    accTitle: Every client library sends the same REST requests to the control plane
    J[Java client] --> API
    N[Node client] --> API
    P[Python client] --> API
    O[Ruby, Go, .NET, Rust, PHP clients] --> API
    C[curl or any HTTP client] --> API
    API["PUT /mockserver/expectation, /verify, /retrieve, /clear, /reset"] --> M[mock-server on port 1080]
```

A library adds nothing the server does not do: every call is one request to the control plane, so whatever a
library sends, `curl` can send too, and the [API reference](api.md) documents it. Which library versions run against
this server in CI is on [Client compatibility](client-compatibility.md). The libraries' version is `9.2.0`, the
version of the REST API this server serves.

The examples follow one scenario, from [Getting started](getting-started.md): the code under test reads the stock
level of item 42 from an inventory service, `GET /inventory/42`, and the test mocks that service.

## Choose a client

| Language | Package | Install | Needs |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-client-java` on Maven Central | Maven or Gradle, below | Java 17 |
| [JavaScript](#javascript) | `mockserver-client` on npm | `npm install --save-dev mockserver-client@9.2.0` | Node.js |
| [Python](#python) | `mockserver-client` on PyPI | `pip install mockserver-client==9.2.0` | Python 3.9 |
| [Ruby](#ruby) | `mockserver-client` gem | `gem install mockserver-client -v 9.2.0` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9` | `go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0` | Go 1.21 |
| [.NET](#net) | `MockServerClient` on NuGet | `dotnet add package MockServerClient --version 9.2.0` | .NET Standard 2.0 or .NET 8 |
| [Rust](#rust) | `mockserver-client` crate | `cargo add --dev mockserver-client@9.2.0` | Rust 1.75 |
| [PHP](#php) | `mock-server/mockserver-client` on Packagist | `composer require --dev mock-server/mockserver-client:9.2.0` | PHP 8.1 |

No language on the list? Send the requests of the **REST API** tabs below with your language's HTTP client.

## Drive the server from a test

With the server running on `localhost:1080` ([Running the server](running.md)), a test does three things through
its client: it creates the expectation before the code under test runs, verifies afterwards that the code asked for
item 42 exactly once, and resets the server for the next test.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );

// ... run the code under test ...

mockServer.verify(request().withMethod("GET").withPath("/inventory/42"), VerificationTimes.exactly(1));
mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});

// ... run the code under test ...

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1); // at least 1, at most 1
await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

with MockServerClient("localhost", 1080) as mock_server:
    mock_server.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(
            status_code=200,
            headers={"Content-Type": ["application/json"]},
            body='{"sku": "42", "inStock": 3}',
        )
    )

    # ... run the code under test ...

    mock_server.verify(HttpRequest(method="GET", path="/inventory/42"), VerificationTimes.exactly(1))
    mock_server.reset()
```

**Ruby**

```ruby
require 'mockserver-client'

mock_server = MockServer::Client.new('localhost', 1080)

mock_server.when(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42')
).respond(
  MockServer::HttpResponse.new(
    status_code: 200,
    headers: { 'Content-Type' => ['application/json'] },
    body: '{"sku": "42", "inStock": 3}'
  )
)

# ... run the code under test ...

mock_server.verify(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42'),
  times: MockServer::VerificationTimes.exactly(1)
)
mock_server.reset
mock_server.close
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

mockServer := mockserver.New("localhost", 1080)

_, err := mockServer.When(
    mockserver.Request().Method("GET").Path("/inventory/42"),
).Respond(
    mockserver.Response().
        StatusCode(200).
        Header("Content-Type", "application/json").
        Body(`{"sku": "42", "inStock": 3}`),
)
if err != nil {
    t.Fatal(err)
}

// ... run the code under test ...

if err := mockServer.Verify(
    mockserver.Request().Method("GET").Path("/inventory/42"),
    mockserver.ExactlyTimes(1),
); err != nil {
    t.Fatal(err)
}
mockServer.Reset()
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var mockServer = new MockServerClient("localhost", 1080);

mockServer.When(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithHeader("Content-Type", "application/json")
        .WithBody("{\"sku\": \"42\", \"inStock\": 3}")
);

// ... run the code under test ...

mockServer.Verify(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
mockServer.Reset();
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

let mock_server = ClientBuilder::new("localhost", 1080).build()?;

mock_server
    .when(HttpRequest::new().method("GET").path("/inventory/42"))
    .respond(
        HttpResponse::new()
            .status_code(200)
            .header("Content-Type", "application/json")
            .body(r#"{"sku": "42", "inStock": 3}"#),
    )?;

// ... run the code under test ...

mock_server.verify(
    HttpRequest::new().method("GET").path("/inventory/42"),
    VerificationTimes::exactly(1),
)?;
mock_server.reset()?;
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

$mockServer = new MockServerClient('localhost', 1080);

$mockServer->when(
    HttpRequest::request()->method('GET')->path('/inventory/42')
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->header('Content-Type', 'application/json')
        ->body('{"sku": "42", "inStock": 3}')
);

// ... run the code under test ...

$mockServer->verify(
    HttpRequest::request()->method('GET')->path('/inventory/42'),
    VerificationTimes::exactly(1)
);
$mockServer->reset();
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'

# the code under test sends this request
curl -i http://localhost:1080/inventory/42

curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'

curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

### When a verification fails

The server answers a verification that does not hold with `406 Not Acceptable` and a message that lists the requests
it received; each library turns that answer into its language's failure, carrying the same message:

| Client | A failed verification | The server cannot be reached |
| --- | --- | --- |
| Java | throws `AssertionError` | throws an unchecked exception |
| JavaScript | the returned promise rejects | the returned promise rejects |
| Python | raises `mockserver.exceptions.MockServerVerificationError`, an `AssertionError` | raises `MockServerConnectionError` |
| Ruby | raises `MockServer::VerificationError` | raises `MockServer::ConnectionError` |
| Go | returns a `*mockserver.VerificationError` | returns an error |
| .NET | throws `MockServer.Client.Exceptions.VerificationException` | throws `MockServerClientException` |
| Rust | returns `Err(Error::VerificationFailure(message))` | returns another `Err` |
| PHP | throws `MockServer\Exception\VerificationException` | throws `MockServer\Exception\ConnectionException` |

Because the Java and Python failures are `AssertionError`s, a test framework reports them as failed assertions, not
as errors. [Verification](verification.md) shows the message and every kind of verification.

## Start the server for the tests

The libraries talk to a server; none of them starts this one. Start mock-server before the tests run, as the image,
the binary, or a Testcontainers module ([Running the server](running.md), [Testcontainers](testcontainers.md)), and
point the client at its host and port.

Several libraries also have a call that downloads and starts a server bundle of their own: `setupMockServer()` in
JavaScript (through the `mockserver-node` package), the `mockserver` pytest fixture when `MOCKSERVER_HOST` is not
set, `MockServer::BinaryLauncher` in Ruby, `mockserver.StartServer` in Go, `MockServerBinaryLauncher.Start` in .NET,
`mockserver_client::launcher::start` in Rust and `BinaryLauncher` in PHP. That bundle is a Java server, not
mock-server, so leave these calls out and connect to the server you started.

## Java

### Add the dependency

The Java client is `mockserver-client-java`, in Maven Central's `org.mock-server` group. Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Gradle:

```kotlin
testImplementation("org.mock-server:mockserver-client-java:9.2.0")
```

Its POM declares its own dependencies (Netty, Jackson and others), which Maven and Gradle resolve together with
yours. If those versions clash with your project's, use **`mockserver-client-java-no-dependencies`** at the same
version instead: the same classes, with every dependency bundled inside the jar under relocated package names, and a
POM that declares none. Both forms work against this server unchanged.

To keep several `org.mock-server` artifacts on one version, import the bill of materials, `mockserver-bom`, and
declare the artifacts without a version. It sets the versions of the `org.mock-server` artifacts only, never those
of their third-party dependencies:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-bom</artifactId>
            <version>9.2.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

In Gradle the same is `testImplementation(platform("org.mock-server:mockserver-bom:9.2.0"))`.

### Connect to the server

`new MockServerClient(host, port)` connects to the server at that address; a third argument adds a context path,
for a server behind a reverse proxy at, say, `/mocks`. `MockServerClient.builder()` names every option, with
`localhost` and `1080` as the defaults:

```java
MockServerClient mockServer = MockServerClient.builder()
    .host("mocks.internal.example.com")
    .port(1080)
    .contextPath("/mocks")
    .secure(true)
    .build();
```

| Builder method (or the method on a client) | What it does |
| --- | --- |
| `secure(true)` (`withSecure(true)`) | talks HTTPS to the control plane; the server accepts HTTP and HTTPS on the same port ([TLS](tls.md)) |
| `controlPlaneJWT(token)` (`withControlPlaneJWT(token)`) | sends `Authorization: Bearer <token>` on every control-plane request; the `Supplier<String>` form is asked again for each request, for a token that expires |
| `controlPlaneBasicAuthentication(user, password)` (`withControlPlaneBasicAuthentication(...)`) | sends a user name and password instead; the server accepts them over HTTPS only, so also set `secure(true)` |
| `proxyConfiguration(...)` | reaches the server through an HTTP proxy |
| `requestOverride(request)` | merges the given fields into every request the client sends |

[Control plane authentication](control-plane-auth.md) says how to turn authentication on in the server. When a JWT
and a user name are both set, the client sends the JWT.

### The other calls

Beside the calls every client has ([What each call is called](#what-each-call-is-called)), the Java client wraps
these endpoints:

| Call | Endpoint | What it does |
| --- | --- | --- |
| `upsert(expectations...)` | `PUT /mockserver/expectation` | creates expectations built as `Expectation` objects, or replaces the one with the same `id` |
| `importExpectations(json)`, `importExpectationsFromFile(path)` | `PUT /mockserver/expectation` | loads expectations from JSON, one or an array, in the shape `retrieveActiveExpectations` returns |
| `importDocument(json, format)` | `PUT /mockserver/import` | imports a HAR, Postman, Pact, WireMock, Mountebank or Mockoon document as expectations; a blank `format` lets the server detect it ([Importing expectations](importing-expectations.md)) |
| `retrieveActiveExpectationsById(id)`, `retrieveRecordedRequestsById(id)` and the other `...ById` forms | `PUT /mockserver/retrieve` | limits a retrieval to what one expectation matched |
| `retrieveMode()`, `setMode(mode)` | `GET` and `PUT /mockserver/mode` | reads and sets the operating mode |
| `deleteLoadScenario(name)` | `DELETE /mockserver/loadScenario/{name}` | stops and removes a load scenario ([Load injection](load-injection.md)) |
| `replay(request)` | `PUT /mockserver/replay` | sends a recorded request again to the real service it was meant for, and returns that service's response |
| `retrieveMetrics()` | `PUT /mockserver/retrieve?type=METRICS` | returns the server's counters as JSON |
| `scrapeMetrics()` | `GET /mockserver/metrics` | returns the Prometheus text, when the server has `metricsEnabled` set |
| `hasStarted()`, `hasStopped()` | `PUT /mockserver/status` | polls until the server answers, or until it stops answering |
| `stop()`, `stopAsync()` | `PUT /mockserver/stop` | stops the server |

`importDocument` refuses `format=recording`, which loads recorded traffic into the event log rather than creating
expectations: send that one to the endpoint yourself. A WireMock stub mapping, for example:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=wiremock" -d '{
  "mappings": [
    {
      "request": { "method": "GET", "url": "/inventory/42" },
      "response": { "status": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
    }
  ]
}'
```

The server answers with the expectations it created and a `warnings` list of anything in the document it could not
represent; `importDocument` logs those warnings.

### Kotlin

`mockserver-client-kotlin` adds a DSL to the Java client: builders and extension functions on `MockServerClient`, so
that an expectation reads as one Kotlin block. It brings in `mockserver-client-java` and the Kotlin standard library:

```kotlin
testImplementation("org.mock-server:mockserver-client-kotlin:9.2.0")
```

```kotlin
import org.mockserver.client.MockServerClient
import org.mockserver.client.kotlin.expect
import org.mockserver.client.kotlin.verify
import org.mockserver.verify.VerificationTimes

val mockServer = MockServerClient("localhost", 1080)

mockServer.expect {
    request {
        method = "GET"
        path = "/inventory/42"
    }
    respond {
        status = 200
        header("Content-Type", "application/json")
        json("""{ "sku": "42", "inStock": 3 }""")
    }
}

// ... run the code under test ...

mockServer.verify(VerificationTimes.exactly(1)) { method = "GET"; path = "/inventory/42" }
```

An expectation block takes `id`, `times`, `timeToLive` and exactly one `request { }`, and one action: `respond`,
`forward` or `error`. The DSL throws `IllegalStateException` before it sends anything when the request or the action
is missing or repeated. `verifySequence { request { ... } }`, `clear { ... }`, `retrieveRecordedRequests { ... }` and
`retrieveActiveExpectations { ... }` take the same request block, and the standalone `request { }`, `response { }`
and `expectation { }` builders return the Java objects, for any method of the Java client. The calls block, as the
Java client's do: from a coroutine, run them in `withContext(Dispatchers.IO)`.

### Spring Boot

`mockserver-spring-boot-starter` registers a `MockServerClient` bean in a Spring Boot application, connected to a
server it starts when the context starts and stops when the context closes. It is off until a property turns it on,
so keep the properties in a test or development profile:

```properties
mockserver.enabled=true
mockserver.port=1080
```

| Property | Default | What it does |
| --- | --- | --- |
| `mockserver.enabled` | `false` | starts the server and registers the bean |
| `mockserver.port` | `0` | the server's port; `0` takes a free one, which `getPort()` on the bean returns |
| `mockserver.initialization-json` | none | a file of expectations the server loads when it starts ([Initializing expectations](initializing-expectations.md)) |
| `mockserver.log-level` | none | the server's log level: `WARN`, `INFO`, `DEBUG` or `OFF` |

The bean is injectable as `MockServerClient` or `ClientAndServer`; a bean of your own replaces it. The starter starts
the server through `ClientAndServer`, like the JUnit 4 rule, the JUnit 5 extension and the Spring test listener:
[Running the server](running.md) says which dependencies make that the mock-server binary.

### Artifacts that start a server

The other `org.mock-server` artifacts start a server inside the test's JVM. With this server, the plain form of
each is used, with `mockserver-netty` excluded and the Java launcher added in its place ([Running the
server](running.md)); their `-no-dependencies` forms carry a Java server inside the jar, which no exclusion removes.

| Artifact | What it gives you | With this server |
| --- | --- | --- |
| `mockserver-netty` | `ClientAndServer`, which starts a server and is its client | replaced by the Java launcher |
| `mockserver-junit-rule` | a JUnit 4 `@Rule` | plain form, with the launcher |
| `mockserver-junit-jupiter` | a JUnit 5 extension, `@MockServerSettings` | plain form, with the launcher |
| `mockserver-spring-test-listener` | a Spring `TestExecutionListener`, `@MockServerTest` | plain form, with the launcher |
| `mockserver-spring-boot-starter` | the [Spring Boot](#spring-boot) bean | plain form, with the launcher |
| `mockserver-integration-testing` | assertion helpers and base classes for integration tests | either form |
| `mockserver-netty:9.2.0:jar-with-dependencies` | a server run as `java -jar` | the mock-server binary instead ([Installation](installation.md#build-the-binary)) |
| `mockserver-maven-plugin`, `mockserver-war`, `mockserver-proxy-war` | a server started by a Maven build, or deployed in a servlet container | none: start the image or the binary ([Running the server](running.md)) |

## JavaScript

The Node client is the `mockserver-client` package on npm:

```sh
npm install --save-dev mockserver-client@9.2.0
```

`mockServerClient(host, port)` returns a client whose every call returns a promise. The full signature is
`mockServerClient(host, port, contextPath, tls, caCertPemFilePath, options)`; `tls` set to `true` talks HTTPS, and
`options` takes:

| Option | What it does |
| --- | --- |
| `bearerToken`, or `bearerTokenSupplier` (a function asked again for each request) | sends `Authorization: Bearer <token>` on every control-plane request |
| `basicAuthUsername`, `basicAuthPassword` | sends a user name and password instead, which the server accepts over HTTPS only |
| `clientCertPemFilePath`, `clientKeyPemFilePath` | presents a client certificate, for a server that requires mutual TLS |
| `callbackWebSocketTimeoutMillis` | how long a callback or breakpoint waits for its WebSocket to be accepted; `10000` by default |

```javascript
const mockServer = mockServerClient('localhost', 1080, undefined, true, undefined, {
  bearerTokenSupplier: () => tokens.current(),
});
```

Callbacks answered by your Node code (`mockWithCallback`) and breakpoints hold a WebSocket open to the server, which
keeps the Node process alive. `close()` closes them, and `reset()` does too. They are shared by every client of the
process pointed at the same host, port and context path, so closing one client's closes them all.

The package resolves its files through an `exports` map. The paths you can import are the package itself
(`mockserver-client`, with named ES-module imports such as `import { mockServerClient } from 'mockserver-client'`)
and `mockserver-client/` followed by `mockServerClient`, `llm`, `mcpMockBuilder`, `a2aMockBuilder`,
`setupMockServer`, `sendRequest` or `webSocketClient`; `mockServer` and `llmTypes` hold TypeScript types only. The
typings refer to Node's `Buffer`, so a TypeScript project needs `@types/node`, and `"node"` in `types` when its
`tsconfig.json` lists them.

The same client runs in a browser: `mockServerClient.js`, in the package and in the client's source repository,
defines the global `mockServerClient` when loaded with a `<script>` tag. The page then calls the control plane from
another origin, which the server allows once `enableCORSForAPI` is set ([CORS](cors.md)).

The `mockserver-node` package, and its Grunt tasks, start a Java server, and have no use with mock-server: start the
server before the test run instead ([Start the server for the tests](#start-the-server-for-the-tests)).

## Python

The Python client is the `mockserver-client` package on PyPI:

```sh
pip install mockserver-client==9.2.0
```

It has two clients with the same calls: `MockServerClient`, which blocks, and `AsyncMockServerClient`, whose calls
are coroutines. Both work as context managers, which close the client's connections at the end of the block:

```python
import asyncio

from mockserver import AsyncMockServerClient, HttpRequest, HttpResponse

async def main():
    async with AsyncMockServerClient("localhost", 1080) as mock_server:
        await mock_server.when(
            HttpRequest(method="GET", path="/inventory/42")
        ).respond(
            HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
        )

asyncio.run(main())
```

The constructor takes `context_path`, `secure`, `ca_cert_path`, `tls_verify`, `client_cert_path` and
`client_key_path` for TLS, and `control_plane_bearer_token`, `control_plane_bearer_token_supplier` or
`control_plane_basic_auth=(user, password)` for an authenticated control plane.

Installing the package also registers a pytest fixture, `mockserver`: a client reset before and after every test.
Set `MOCKSERVER_HOST` and `MOCKSERVER_PORT` to the server you started, and the fixture connects to it:

```python
from mockserver import HttpRequest, HttpResponse

def test_reads_the_stock_level(mockserver):
    mockserver.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
    )
```

```sh
MOCKSERVER_HOST=localhost MOCKSERVER_PORT=1080 pytest
```

## Ruby

The Ruby client is the `mockserver-client` gem. In a `Gemfile`:

```ruby
gem 'mockserver-client', '9.2.0'
```

`MockServer::Client.new(host, port)` takes the keywords `context_path:`, `secure:`, `ca_cert_path:`, `tls_verify:`
and `control_plane_basic_auth:`. Given a block, it yields the client and closes it after the block. `include
MockServer` at the top of a file lets you write `HttpRequest` for `MockServer::HttpRequest`.

```ruby
require 'mockserver-client'
include MockServer

Client.new('localhost', 1080) do |mock_server|
  mock_server.when(
    HttpRequest.new(method: 'GET', path: '/inventory/42')
  ).respond(
    HttpResponse.new(status_code: 200, body: '{"sku": "42", "inStock": 3}')
  )
end
```

## Go

The Go client is a module of the client's source repository:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0
```

`mockserver.New(host, port, options...)` takes options for the connection: `WithTLS()`, `WithContextPath(path)`,
`WithCACertPEMPath(path)`, `WithClientCertPEM(certPath, keyPath)`, `WithTimeout(duration)`,
`WithControlPlaneBearerToken(token)`, `WithControlPlaneBearerTokenSupplier(func)` and
`WithControlPlaneBasicAuthentication(user, password)`. Every call returns an `error` as its last result:

```go
mockServer := mockserver.New("localhost", 1080, mockserver.WithTimeout(5*time.Second))

requests, err := mockServer.RetrieveRecordedRequests(mockserver.Request().Path("/inventory/42"))
```

## .NET

The .NET client is the `MockServerClient` package on NuGet; its namespace is `MockServer.Client`, with the request
and response types in `MockServer.Client.Models`:

```xml
<PackageReference Include="MockServerClient" Version="9.2.0" />
```

`new MockServerClient(host, port, contextPath, secure)` connects to the server; the client is `IDisposable`, so
`using var` disposes of it at the end of the scope. Every call has an `...Async` form that returns a `Task`:

```csharp
await mockServer.VerifyAsync(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
```

`WithControlPlaneBasicAuthentication(user, password)` on the client sends a user name and password to an
authenticated control plane.

## Rust

The Rust client is the `mockserver-client` crate. It uses `reqwest`'s blocking client, so tests need no async
runtime:

```toml
[dev-dependencies]
mockserver-client = "9.2.0"
```

`ClientBuilder::new(host, port)` configures the connection, with `.secure(true)` for HTTPS and
`.control_plane_basic_authentication(user, password)` for an authenticated control plane, and `.build()` returns the
`MockServerClient`. Every call returns `mockserver_client::Result`, so a test that returns a `Result` can use `?`
throughout:

```rust
#[test]
fn reads_the_stock_level() -> mockserver_client::Result<()> {
    let mock_server = ClientBuilder::new("localhost", 1080).build()?;
    mock_server.reset()?;
    // ... create the expectation, run the code under test, verify ...
    Ok(())
}
```

## PHP

The PHP client is the `mock-server/mockserver-client` package on Packagist, built on Guzzle:

```sh
composer require --dev mock-server/mockserver-client:9.2.0
```

`new MockServerClient($host, $port, $contextPath, $secure, $guzzleOptions, $controlPlaneBearerToken)` connects to
the server; every argument has a default (`'localhost'`, `1080`, no context path, plain HTTP), and named arguments
pick the ones you need. `withControlPlaneBasicAuthentication($user, $password)` sends a user name and password
instead of a token:

```php
$mockServer = new MockServerClient(port: 1080, controlPlaneBearerToken: getenv('MOCK_SERVER_TOKEN'));
```

## What each call is called

The calls every client has, with the endpoint each one sends. The arguments are a request matcher built with the
client's request builder (`request` in the table), and for a verification the number of times.

| What | Java | JavaScript | Python | Ruby |
| --- | --- | --- | --- | --- |
| Create an expectation | `when(request).respond(response)` | `mockAnyResponse(expectation)` | `when(request).respond(response)` | `when(request).respond(response)` |
| Verify requests | `verify(request, VerificationTimes.exactly(1))` | `verify(request, atLeast, atMost)` | `verify(request, VerificationTimes.exactly(1))` | `verify(request, times: VerificationTimes.exactly(1))` |
| Verify an order | `verify(request1, request2, ...)` | `verifySequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` |
| Retrieve recorded requests | `retrieveRecordedRequests(request)` | `retrieveRecordedRequests(request)` | `retrieve_recorded_requests(request)` | `retrieve_recorded_requests(request: request)` |
| Retrieve active expectations | `retrieveActiveExpectations(request)` | `retrieveActiveExpectations(request)` | `retrieve_active_expectations(request)` | `retrieve_active_expectations(request: request)` |
| Retrieve recorded expectations | `retrieveRecordedExpectations(request)` | `retrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(request)` | `retrieve_recorded_expectations(request: request)` |
| Retrieve the log | `retrieveLogMessages(request)` | `retrieveLogMessages(request)` | `retrieve_log_messages(request)` | `retrieve_log_messages(request: request)` |
| Clear | `clear(request, ClearType.LOG)` | `clear(request, 'LOG')` | `clear(request, "LOG")` | `clear(request, type: 'LOG')` |
| Reset | `reset()` | `reset()` | `reset()` | `reset` |
| Listen on more ports | `bind(port...)` | `bind([port, ...])` | `bind(port, ...)` | `bind(port, ...)` |

| What | Go | .NET | Rust | PHP |
| --- | --- | --- | --- | --- |
| Create an expectation | `When(request).Respond(response)` | `When(request).Respond(response)` | `when(request).respond(response)` | `when($request)->respond($response)` |
| Verify requests | `Verify(request, ExactlyTimes(1))` | `Verify(request, VerificationTimes.ExactlyTimes(1))` | `verify(request, VerificationTimes::exactly(1))` | `verify($request, VerificationTimes::exactly(1))` |
| Verify an order | `VerifySequence(request1, request2, ...)` | `VerifySequence(request1, request2, ...)` | `verify_sequence(vec![request1, request2])` | `verifySequence($request1, $request2, ...)` |
| Retrieve recorded requests | `RetrieveRecordedRequests(request)` | `RetrieveRecordedRequests(request)` | `retrieve_recorded_requests(Some(&request))` | `retrieveRecordedRequests($request)` |
| Retrieve active expectations | `RetrieveActiveExpectations(request)` | `RetrieveActiveExpectations(request)` | `retrieve_active_expectations(Some(&request))` | `retrieveActiveExpectations($request)` |
| Retrieve recorded expectations | `RetrieveRecordedExpectations(request)` | `RetrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(Some(&request))` | `retrieveRecordedExpectations($request)` |
| Retrieve the log | `RetrieveLogMessages(request)` | `RetrieveLogMessages(request)` | `retrieve_log_messages(Some(&request))` | `retrieveLogMessages($request)` |
| Clear | `Clear(request, mockserver.ClearLog)` | `Clear(request, "LOG")` | `clear(Some(&request), Some(ClearType::Log))` | `clear($request, 'LOG')` |
| Reset | `Reset()` | `Reset()` | `reset()` | `reset()` |
| Listen on more ports | `Bind(port, ...)` | `Bind(port, ...)` | `bind(&[port])` | `bind($port, ...)` |

The REST API requests behind them, for item 42 of the scenario:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s http://localhost:1080/inventory/42
-->

```bash status=202
# verify an order: item 42 was asked for, and nothing else is required before or after it
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [ { "method": "GET", "path": "/inventory/42" } ]
}'
```

```bash
# retrieve the recorded requests, the active expectations, the recorded expectations and the log
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/inventory/42" }'
```

`retrieve` also takes `format=JAVA`, which returns the expectations as Java client code, and `type=REQUEST_RESPONSES`,
the requests with the responses the server gave.

```bash
# clear the log of item 42 and keep its expectation (type=EXPECTATIONS keeps the log, type=ALL clears both)
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=LOG" -d '{ "path": "/inventory/42" }'

# listen on one more port as well, a free one; the answer names it
curl -s -X PUT http://localhost:1080/mockserver/bind -d '{ "ports": [0] }'

# remove every expectation and everything recorded
curl -i -X PUT http://localhost:1080/mockserver/reset
```

[Verification](verification.md), [Clearing and resetting](clearing-and-resetting.md) and the
[API reference](api.md) cover each request in full. The server also serves its API description, in OpenAPI 3, at
`GET /mockserver/openapi.yaml`:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n 1,3p
```
