# Testcontainers

[Testcontainers](https://testcontainers.com) starts a throwaway container of the server for a test run and removes it
afterwards. MockServer publishes Testcontainers modules for eight languages; each starts MockServer's image,
`mockserver/mockserver`, by default, waits until it is ready, and gives the connection details (host, port, base URL)
and, in every language but Go, a client already pointed at it. Each module takes another image, and given this one,
starts this server instead: the modules, like the clients, are MockServer's, used unchanged.

The image to give them is `quay.io/oxidestack/mock-server:9.2.0-rc.1` ([Installation](installation.md#run-the-image)),
in Java declared a substitute for MockServer's:

```java
DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1").asCompatibleSubstituteFor("mockserver/mockserver")
```

**The image's version.** Every module derives its default image tag from the MockServer client's version, so that the
container matches the client (`mockserver/mockserver:mockserver-9.2.0` for the 9.2.0 client, `latest` when the
version cannot be found). This image carries the same `mockserver-<version>` tag on each release
([Installation](installation.md#pull-the-image)): for a client of version `<version>`, name
`quay.io/oxidestack/mock-server:mockserver-<version>`.

**Keeping tests fast:** [Fast tests](fast-tests.md) gives the patterns that keep a container-based suite quick: one container per
suite with `reset()` between tests, container reuse, memory limits.

| Language | Package, registry | Add the dependency |
| --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-testcontainers` (Maven Central) | `<artifactId>mockserver-testcontainers</artifactId>` |
| [.NET](#net) | `MockServer.Testcontainers` (NuGet) | `dotnet add package MockServer.Testcontainers` |
| [Node.js](#nodejs) | `@mockserver/testcontainers` (npm) | `npm install --save-dev @mockserver/testcontainers` |
| [Python](#python) | `testcontainers-mockserver` (PyPI) | `pip install testcontainers-mockserver` |
| [Rust](#rust) | `testcontainers-mockserver` (crates.io) | `[dev-dependencies]` in `Cargo.toml` |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` | `go get github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` |
| [Ruby](#ruby) | `testcontainers-mockserver` (RubyGems) | `gem install testcontainers-mockserver` |
| [PHP](#php) | `mock-server/mockserver-testcontainers` (Packagist) | `composer require --dev mock-server/mockserver-testcontainers` |

What this project's CI runs is Testcontainers' own Java module, `org.testcontainers:testcontainers-mockserver`
2.0.5, with MockServer's Java client 9.2.0, against this image
([Testcontainers' own Java module](#testcontainers-own-java-module)).
The other modules are not run against it yet; [Client compatibility](client-compatibility.md) lists what is tested.

## Container readiness

Every module above waits for readiness itself: this section matters only when you start the image with a plain
`GenericContainer` and write the wait yourself.

The server gives two readiness signals, and the status endpoint is the more robust:

- **the status endpoint**: `PUT /mockserver/status` answers 200 once the server takes requests. The image's own
  `HEALTHCHECK` asks it, and it does not depend on a log's wording or level;
- **the start-up log line**: the server logs an `INFO` line once it has bound its port(s).

To wait on the log line, match `started on port` **without** the colon. The line is singular or plural with the number
of ports:

```text
2026-12-01T15:58:22.115655Z  INFO mock_server::server: port=1080 started on port: 1080
2026-12-01T15:58:22.115655Z  INFO mock_server::server: port=1080 started on ports: [1080, 1090]
```

A pattern written as `.*started on port:.*` matches the first form and silently stops matching once a second port is
configured: the wait then blocks until it times out, with nothing in the log to say why. Prefer:

```java
// Java, Testcontainers
.waitingFor(Wait.forLogMessage(".*started on port.*", 1))
```

The line is logged at `INFO`, so `MOCKSERVER_LOG_LEVEL=WARN` or above suppresses it, and any wait on it with it. The
status endpoint does not depend on the log level.

The console line around the message is this server's own (a UTC timestamp, the level, the target and the port
first, [Operations](operations.md#logging)); the message itself, which a log wait matches, is MockServer's.

## Java

MockServer publishes a Testcontainers module of its own, `mockserver-testcontainers`, which starts the image for the
duration of a test and gives a client pointed at it.

**Add the dependency.** Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-testcontainers</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Gradle:

```groovy
testImplementation 'org.mock-server:mockserver-testcontainers:9.2.0'
```

The module brings Testcontainers and MockServer's Java client with it, so a test needs no other MockServer dependency.

**Basic usage.** Start the container with this image, set up an expectation through the client it gives, then point
the system under test at the container:

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.testcontainers.MockServerContainer;
import org.junit.jupiter.api.Test;
import org.testcontainers.utility.DockerImageName;

import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

class ExampleTest {

    @Test
    void shouldMockResponse() {
        try (MockServerContainer mockServer = new MockServerContainer(
                DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1")
                    .asCompatibleSubstituteFor("mockserver/mockserver"))) {
            mockServer.start();

            MockServerClient client = mockServer.getClient();
            client
                .when(request().withPath("/hello"))
                .respond(response().withBody("world"));

            // point the system under test at mockServer.getEndpoint()
            // e.g. http://<host>:<mapped-port>/hello  ->  "world"
        }
    }
}
```

The module checks that the image is compatible with `mockserver/mockserver`; `asCompatibleSubstituteFor` declares
it. `getEndpoint()` and `getSecureEndpoint()` give the HTTP and HTTPS base URLs (both on the one port), and
`getServerPort()` the mapped port. The client `getClient()` returns is cached, and stopped with the container.

**Configuration helpers.** Each configures the container before it starts, and returns it for chaining:

| Helper | What it does |
| --- | --- |
| `withServerPort(int)` | the port the server listens on inside the container |
| `withDnsPort(int)` | turns the DNS mock on and exposes its port over UDP |
| `withTransparentProxy()` | turns transparent proxy mode on and adds the `NET_ADMIN` capability; the iptables or redirect rules are yours to set |
| `withHttp3(int)` | turns HTTP/3 (QUIC) on and exposes its port over UDP |
| `withInitializationJson(String)` | copies an initialisation JSON file into the container and loads its expectations at start-up |
| `withLogLevel(String)` | the log level, e.g. `DEBUG` |
| `withProperty(key, value)`, `withProperties(Map)` | any configuration property, by its environment variable's name (e.g. `MOCKSERVER_MAX_EXPECTATIONS`) |

To connect the server to other containers (an AsyncAPI broker, for example), use Testcontainers' own
`withNetwork(Network)` and `withNetworkAliases(String...)`, inherited from `GenericContainer`.

**Pinning the image.** Pass the image, as above, with the tag you want:

```java
new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:mockserver-9.2.0")
        .asCompatibleSubstituteFor("mockserver/mockserver")
);
```

### Testcontainers' own Java module

Testcontainers itself ships a MockServer module, `org.testcontainers:testcontainers-mockserver` (the class
`org.testcontainers.mockserver.MockServerContainer`). MockServer's documentation calls it superseded by the module
above (it exposes one port, pins an older default image and has no configuration helpers); it is the one this
project's CI runs, with MockServer's Java client, against this image:

```java
MockServerContainer mockServer = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
mockServer.start();
MockServerClient client = new MockServerClient(mockServer.getHost(), mockServer.getServerPort());
```

## .NET

The `MockServer.Testcontainers` NuGet package works with [Testcontainers for .NET](https://dotnet.testcontainers.org/).
It starts the container, waits until it is ready, and gives its URL. Its C# namespace is `Testcontainers.MockServer`
(NuGet reserves the `Testcontainers.*` id prefix, so the package id and the `using` differ).

**Add the dependency:**

```sh
dotnet add package MockServer.Testcontainers
```

It needs the .NET 8.0 SDK and Docker.

**Basic usage:**

```csharp
using Testcontainers.MockServer;

// Create and start a MockServer container
await using var container = new MockServerBuilder()
    .WithImage("quay.io/oxidestack/mock-server:9.2.0-rc.1")
    .WithLogLevel("INFO")
    .Build();

await container.StartAsync();

// Get the connection URL
var url = container.GetUrl();        // http://localhost:xxxxx

// Use MockServer via its REST API
using var httpClient = new HttpClient();

// Create an expectation
var expectation = """
    {
        "httpRequest": { "method": "GET", "path": "/hello" },
        "httpResponse": { "statusCode": 200, "body": "world" }
    }
    """;

await httpClient.SendAsync(new HttpRequestMessage(HttpMethod.Put, $"{url}/mockserver/expectation")
{
    Content = new StringContent(expectation, System.Text.Encoding.UTF8, "application/json")
});

// Issue a request that matches the expectation
var response = await httpClient.GetStringAsync($"{url}/hello");
// response == "world"
```

`GetUrl()` gives the HTTP base URL, `GetSecureUrl()` the HTTPS one, and `GetConnectionString()` `host:port`. The
example drives the server through its REST API; `container.GetClient()` gives MockServer's .NET client
(`MockServer.Client`, a dependency of the package), already pointed at it, with a typed fluent API.

**Builder configuration:**

| Method | What it does |
| --- | --- |
| `WithLogLevel(string)` | the log level (`INFO`, `DEBUG`, `WARN`, `ERROR`, `TRACE`) |
| `WithMockServerProperty(string, string)` | any configuration property, as an environment variable |
| `WithImage(string)` | the image: this server's, as above |
| `WithPortBinding(int, int)` | binds a given host port to the container's port |

## Node.js

The `@mockserver/testcontainers` npm package works with [Testcontainers for Node.js](https://node.testcontainers.org/),
on Node.js 18 or later, with TypeScript types included.

**Add the dependency:**

```sh
npm install --save-dev @mockserver/testcontainers
```

It needs Docker, and Node.js 18 or later.

**Basic usage:**

```javascript
import { MockServerContainer } from "@mockserver/testcontainers";

// Start a container of this server (pulls the image if needed)
const container = await MockServerContainer.start({
  image: "quay.io/oxidestack/mock-server:9.2.0-rc.1",
});

// Get the URL to connect to
const url = container.getUrl(); // e.g. http://localhost:32789

// Create an expectation via the REST API
await fetch(`${url}/mockserver/expectation`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    httpRequest: { method: "GET", path: "/hello" },
    httpResponse: { statusCode: 200, body: "world" },
  }),
});

// Make requests against the mock
const response = await fetch(`${url}/hello`);
console.log(await response.text()); // "world"

// Stop the container when done
await container.stop();
```

`MockServerContainer.start(options?)` takes an `image`, a `serverPort` and an `env` map. The started container gives
`getUrl()`, `getEndpoint()` (the same), `getSecureEndpoint()`, `getHost()` and `getPort()`. The example drives the
server through its REST API; `container.getClient()` gives MockServer's Node client, `mockserver-client` (a dependency
of the module), already pointed at it.

## Python

The `testcontainers-mockserver` PyPI package works with [Testcontainers for Python](https://testcontainers.com) 4.0.0 or
later, on Python 3.9 or later, as a context manager.

**Add the dependency:**

```sh
pip install testcontainers-mockserver
```

It needs Python 3.9 or later, testcontainers 4.0.0 or later, and Docker.

**Basic usage:**

```python
from testcontainers_mockserver import MockServerContainer
import requests

with MockServerContainer(image="quay.io/oxidestack/mock-server:9.2.0-rc.1") as mockserver:
    url = mockserver.get_url()  # e.g. "http://localhost:49152"

    # Create an expectation
    requests.put(f"{url}/mockserver/expectation", json={
        "httpRequest": {"method": "GET", "path": "/hello"},
        "httpResponse": {"statusCode": 200, "body": "world"},
    })

    # Match it
    resp = requests.get(f"{url}/hello")
    assert resp.text == "world"
```

The container stops when the `with` block ends. `get_url()`, `get_secure_url()`, `get_host()` and `get_port()` give
the connection details. The example drives the server through its REST API; `mockserver.get_client()` gives
MockServer's Python client (the `mockserver-client` package, a dependency of the module), already pointed at it.

**Configuration helpers:**

| Method | What it does |
| --- | --- |
| `with_server_port(port)` | the port the server listens on inside the container |
| `with_log_level(level)` | sets `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | sets any of the server's environment variables |
| `with_initialization_json(path)` | an expectations JSON file loaded when the container starts |

## Rust

The `testcontainers-mockserver` crate works with the [testcontainers](https://crates.io/crates/testcontainers) crate,
with synchronous and asynchronous (Tokio) test runners.

**Add the dependency** to `Cargo.toml`:

```toml
[dev-dependencies]
testcontainers-mockserver = "7.0"
testcontainers = { version = "0.23", features = ["blocking"] }
reqwest = { version = "0.12", features = ["blocking"] }
```

It needs Rust 1.70 or later (2021 edition) and Docker.

The module's image name is fixed, `mockserver/mockserver`; its constructor takes a tag only. testcontainers'
`ImageExt::with_name` and `with_tag` replace both, which starts this server.

**Synchronous:**

```rust
use testcontainers::runners::SyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer;

#[test]
fn test_with_mockserver() {
    let container = MockServer::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.0-rc.1")
        .start()
        .unwrap();
    let base_url = testcontainers_mockserver::base_url(&container);

    // Create an expectation
    let client = reqwest::blocking::Client::new();
    client.put(format!("{base_url}/mockserver/expectation"))
        .header("Content-Type", "application/json")
        .body(r#"[{
            "httpRequest": { "method": "GET", "path": "/hello" },
            "httpResponse": { "statusCode": 200, "body": "world" }
        }]"#)
        .send()
        .unwrap();

    // Call the mocked endpoint
    let resp = client.get(format!("{base_url}/hello")).send().unwrap();
    assert_eq!(resp.status(), 200);
    assert_eq!(resp.text().unwrap(), "world");
}
```

**Asynchronous (Tokio):**

```rust
use testcontainers::runners::AsyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer;

#[tokio::test]
async fn test_with_mockserver_async() {
    let container = MockServer::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.0-rc.1")
        .start()
        .await
        .unwrap();
    let base_url = testcontainers_mockserver::async_base_url(&container).await;
    // ... use base_url with an async HTTP client
}
```

The examples drive the server through its REST API; `testcontainers_mockserver::client(&container)` (or
`async_client`) gives MockServer's Rust client, `mockserver-client` (a dependency of the crate), already pointed at it.

The module waits for the `started on port` log line ([Container readiness](#container-readiness)), as the Rust
testcontainers crate has no HTTP wait.

**Configuration:**

```rust
use testcontainers_mockserver::MockServer;

let image = MockServer::new("mockserver-9.1.0")
    .with_env("MOCKSERVER_LOG_LEVEL", "DEBUG")
    .with_env("MOCKSERVER_MAX_EXPECTATIONS", "500")
    .with_server_port(9090);
```

`with_env(key, value)` sets any of the server's environment variables, and `with_server_port(port)` the port it
listens on in the container. `MockServer::new(tag)` names a tag of `mockserver/mockserver`; give this image with
`with_name` and `with_tag`, as above.

## Go

The Go module works with [Testcontainers for Go](https://golang.testcontainers.org/). It starts the container, waits
until it is ready, and gives `URL(ctx)` and `ServerPort(ctx)`.

**Add the dependency:**

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9
```

It needs Go 1.25 or later and Docker.

**Basic usage:**

```go
package example_test

import (
    "context"
    "net/http"
    "strings"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9"
)

func Example() {
    ctx := context.Background()

    // Start a container of this server
    ctr, err := mockserver.Run(ctx, "quay.io/oxidestack/mock-server:9.2.0-rc.1")
    if err != nil {
        // handle error
    }
    defer ctr.Terminate(ctx)

    // Get the base URL
    url, err := ctr.URL(ctx)
    if err != nil {
        // handle error
    }

    // Create an expectation
    expectation := `{
        "httpRequest": {"method": "GET", "path": "/hello"},
        "httpResponse": {"statusCode": 200, "body": "world"}
    }`
    req, _ := http.NewRequestWithContext(ctx, http.MethodPut, url+"/mockserver/expectation",
        strings.NewReader(expectation))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)

    // Call the mocked endpoint
    resp, _ := http.Get(url + "/hello")
    // resp.StatusCode == 200
}
```

`mockserver.Run(ctx, image, opts...)` takes the image (`mockserver.DefaultImage` is MockServer's) and optional
`testcontainers.ContainerCustomizer` values. `Run` returns once `/mockserver/status` answers 200. `ctr.URL(ctx)` gives
the HTTP base URL, and `ctr.ServerPort(ctx)` the mapped port. The example drives the server through its REST API; for
a typed fluent API, make MockServer's Go client, `mockserver-client-go`, from the container's host and port:
`mockserver.New(host, port)` with `ctr.Host(ctx)` and `ctr.ServerPort(ctx)`.

## Ruby

The `testcontainers-mockserver` gem works with
[Testcontainers for Ruby](https://github.com/testcontainers/testcontainers-ruby). It starts the container, waits until
it is ready, and gives the connection details and MockServer's Ruby client, `mockserver-client`, already pointed at
it.

**Add the dependency:**

```ruby
# Gemfile
gem "testcontainers-mockserver", group: :test
```

It needs Ruby 3.0 or later and Docker.

**Basic usage:**

```ruby
require "testcontainers/mockserver"

container = Testcontainers::MockServerContainer.new("quay.io/oxidestack/mock-server:9.2.0-rc.1").start

# A ready-wired MockServer client pointed at the mapped host/port
client = container.client
client
  .when(MockServer::HttpRequest.request(path: "/hello"))
  .respond(MockServer::HttpResponse.response(status_code: 200, body: "world"))

# Point the system under test at the container endpoint
container.endpoint        # => "http://localhost:49152"

container.stop            # also closes the cached client
```

`client` (a `MockServer::Client`), `endpoint` and `secure_endpoint` (HTTP and HTTPS on the one port), `server_port` and
`host` give the connection details. The block form, `MockServerContainer.new(image).use { |c| ... }`, stops the
container at the block's end.

**Configuration helpers:**

| Method | What it does |
| --- | --- |
| `with_server_port(port)` | the port the server listens on inside the container |
| `with_log_level(level)` | sets `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | sets any of the server's environment variables |
| `with_initialization_json(path)` | mounts an expectations JSON file loaded when the container starts |

## PHP

The `mock-server/mockserver-testcontainers` package works with
[Testcontainers for PHP](https://github.com/testcontainers/testcontainers-php). It starts the container, waits until
it is ready, and gives the connection details and MockServer's PHP client, `mock-server/mockserver-client`, already
pointed at it.

**Add the dependency:**

```sh
composer require --dev mock-server/mockserver-testcontainers
```

It needs PHP 8.1 or later and Docker.

**Basic usage:**

```php
use MockServer\Testcontainers\MockServerContainer;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$container = (new MockServerContainer('quay.io/oxidestack/mock-server:9.2.0-rc.1'))->start();

// A ready-wired MockServer client pointed at the mapped host/port.
// (getMockServerClient() is the PHP analogue of Java's getClient() — the
// inherited getClient() name is reserved by Testcontainers for the Docker client.)
$client = $container->getMockServerClient();
$client
    ->when(HttpRequest::request()->method('GET')->path('/hello'))
    ->respond(HttpResponse::response()->statusCode(200)->body('world'));

// Point the system under test at the container endpoint
$container->getEndpoint();   // "http://localhost:49152"

$container->stop();
```

`getEndpoint()` and `getSecureEndpoint()` give the HTTP and HTTPS base URLs, `getServerPort()` the mapped port, and
`getMockServerClient()` the client.

**Configuration helpers:**

| Method | What it does |
| --- | --- |
| `withServerPort(int)` | the port the server listens on inside the container |
| `withLogLevel(string)` | sets `MOCKSERVER_LOG_LEVEL` |
| `withMockServerProperty(key, value)` | any configuration property, by its environment variable's name |
| `withInitializationJson(path)` | copies an expectations JSON file into the container and loads it at start-up |

Testcontainers' own `GenericContainer` helpers (`withNetwork`, `withEnvironment` and the others) are inherited.

See also [Fast tests](fast-tests.md), [Running the server](running.md#testcontainers) and MockServer's clients ([Clients](clients.md)).

---

*Derived from MockServer's documentation, [Testcontainers](https://www.mock-server.com/mock_server/mockserver_testcontainers.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
