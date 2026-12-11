# Testcontainers

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/testcontainers.md) · [中文](../i18n/zh/guide/testcontainers.md) · [Español](../i18n/es/guide/testcontainers.md)
<!-- languages:end -->

[Testcontainers](https://testcontainers.com) lets a test run start its own container of mock-server and remove it
afterwards, so the tests need nothing installed or running beforehand except Docker. Modules exist for Java,
JavaScript, Python, Ruby, Go, .NET, Rust and PHP. Each starts the image you name, waits until the server is ready,
and gives you its address, and in most languages a client already pointed at it.

```mermaid
sequenceDiagram
    accTitle: A Testcontainers module runs mock-server for one test run
    participant T as Your tests
    participant TC as Testcontainers module
    participant D as Docker
    participant M as mock-server container
    T->>TC: start, with the image's name
    TC->>D: create and start the container
    TC->>M: PUT /mockserver/status, until 200
    TC-->>T: host, mapped port, client
    T->>M: expectations, the code under test, verifications
    T->>TC: stop
    TC->>D: remove the container
```

The examples on this page test an inventory client: they mock `GET /inventory/42` in the container and point the
code under test at the address the module gives.

## Start a container in your tests

Give the module this image, `quay.io/oxidestack/mock-server:9.2.1`. Left to their defaults, the modules start
another image.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.testcontainers.MockServerContainer;
import org.testcontainers.utility.DockerImageName;

class InventoryClientTest {

    @Test
    void readsTheStockLevel() {
        try (MockServerContainer mockServer = new MockServerContainer(
                DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
                    .asCompatibleSubstituteFor("mockserver/mockserver"))) {
            mockServer.start();

            MockServerClient client = mockServer.getClient();
            client
                .when(request().withPath("/inventory/42"))
                .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

            // point the inventory client at mockServer.getEndpoint()
        }
    }
}
```

`asCompatibleSubstituteFor` tells the module that this image may stand in for the one it expects; without it, the
module refuses to start.

**JavaScript**

```javascript
import { MockServerContainer } from '@mockserver/testcontainers';

const container = await MockServerContainer.start({
  image: 'quay.io/oxidestack/mock-server:9.2.1',
});

const mockServer = container.getClient();
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});

// point the inventory client at container.getUrl()

await container.stop();
```

**Python**

```python
from mockserver import HttpRequest, HttpResponse
from testcontainers_mockserver import MockServerContainer

with MockServerContainer(image="quay.io/oxidestack/mock-server:9.2.1") as container:
    mock_server = container.get_client()
    mock_server.when(
        HttpRequest.request("/inventory/42")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}')
    )

    # point the inventory client at container.get_url()
```

The container stops when the `with` block ends.

**Ruby**

```ruby
require 'testcontainers/mockserver'

container = Testcontainers::MockServerContainer.new('quay.io/oxidestack/mock-server:9.2.1').start

container.client
  .when(MockServer::HttpRequest.request(path: '/inventory/42'))
  .respond(MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}'))

# point the inventory client at container.endpoint

container.stop
```

`MockServerContainer.new(image).use { |c| ... }` stops the container when the block ends.

**Go**

```go
import (
    "context"
    "testing"

    mockserverclient "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    ctx := context.Background()

    ctr, err := mockserver.Run(ctx, "quay.io/oxidestack/mock-server:9.2.1")
    if err != nil {
        t.Fatal(err)
    }
    defer ctr.Terminate(ctx)

    client, err := ctr.Client(ctx)
    if err != nil {
        t.Fatal(err)
    }
    if _, err := client.When(mockserverclient.Request().Path("/inventory/42")).
        Respond(mockserverclient.Response().Body(`{"sku": "42", "inStock": 3}`)); err != nil {
        t.Fatal(err)
    }

    // point the inventory client at the address from ctr.URL(ctx)
}
```

**.NET**

```csharp
using MockServer.Client.Models;
using Testcontainers.MockServer;

await using var container = new MockServerBuilder()
    .WithImage("quay.io/oxidestack/mock-server:9.2.1")
    .Build();
await container.StartAsync();

container.GetClient()
    .When(HttpRequest.Request().WithPath("/inventory/42"))
    .Respond(HttpResponse.Response().WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

// point the inventory client at container.GetUrl()
```

The package is `MockServer.Testcontainers`; its namespace is `Testcontainers.MockServer`.

**Rust**

```rust
use mockserver_client::{HttpRequest, HttpResponse};
use testcontainers::runners::SyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer;

#[test]
fn reads_the_stock_level() {
    let container = MockServer::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.1")
        .start()
        .unwrap();

    let client = testcontainers_mockserver::client(&container).unwrap();
    client
        .when(HttpRequest::new().path("/inventory/42"))
        .respond(HttpResponse::new().body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // point the inventory client at testcontainers_mockserver::base_url(&container)
}
```

The module fixes the image's name, so `with_name` and `with_tag` from testcontainers' `ImageExt` replace both. The
container stops when it is dropped.

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testcontainers\MockServerContainer;

$container = (new MockServerContainer('quay.io/oxidestack/mock-server:9.2.1'))->start();

$container->getMockServerClient()
    ->when(HttpRequest::request()->path('/inventory/42'))
    ->respond(HttpResponse::response()->body('{"sku": "42", "inStock": 3}'));

// point the inventory client at $container->getEndpoint()

$container->stop();
```

The client is `getMockServerClient()`: Testcontainers for PHP already uses `getClient()` for the Docker client.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Without a module, start the image with your language's generic container and wait until this request answers
`200` ([Wait until the server is ready](#wait-until-the-server-is-ready)).

<!-- /tabs -->

## One container for the whole run

Starting a container takes far longer than resetting a server. Start one when the run begins, share it across the
test classes or files, and reset it before each test with the client's `reset()`
([Client compatibility](client-compatibility.md#a-clean-server-for-every-test) shows the pattern in each language).
[Fast tests](fast-tests.md) adds container reuse between runs and memory limits.

## Pin the image's version

A module left to its default picks a tag from the version of the client library it was built with, so that server
and client match. With this image, name the tag yourself:

- `quay.io/oxidestack/mock-server:9.2.1`, the release candidate these pages document;
- `quay.io/oxidestack/mock-server:mockserver-<version>` for a release: each release also carries the tag
  `mockserver-<version>` that the modules derive, so the version of your client names the matching image
  ([Installation](installation.md#pull-the-image)).

## Wait until the server is ready

Every module waits by itself. When you start the image with a generic container instead, wait on one of two signals:

- **The status endpoint**, the more robust: `PUT /mockserver/status` answers `200` once the server takes requests.
  The image's own health check asks it.
- **The start-up line** the server logs at `INFO` once it has bound its ports. It reads `started on port: 1080` for
  one port, and `started on ports: [1080, 1090]` for several:

```text
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on port: 1080
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on ports: [1080, 1090]
```

Match `started on port`, without the colon, so that the wait still works when a second port is added:

```java
new GenericContainer<>("quay.io/oxidestack/mock-server:9.2.1")
    .withExposedPorts(1080)
    .waitingFor(Wait.forLogMessage(".*started on port.*", 1));
```

At `MOCKSERVER_LOG_LEVEL=WARN` or above the line is not logged, and a wait on it times out; the status endpoint
answers at every log level.

## Module reference

| Language | Package | Add it | Needs |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-testcontainers` | Maven or Gradle, below | Java 17 |
| [JavaScript](#javascript) | `@mockserver/testcontainers` (npm) | `npm install --save-dev @mockserver/testcontainers` | Node.js 20 or 22 and later |
| [Python](#python) | `testcontainers-mockserver` (PyPI) | `pip install testcontainers-mockserver` | Python 3.9, testcontainers 4.0 |
| [Ruby](#ruby) | `testcontainers-mockserver` (RubyGems) | `gem "testcontainers-mockserver", group: :test` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` | `go get` that path | Go 1.25 |
| [.NET](#net) | `MockServer.Testcontainers` (NuGet) | `dotnet add package MockServer.Testcontainers` | .NET 8 |
| [Rust](#rust) | `testcontainers-mockserver` (crates.io) | `cargo add --dev testcontainers-mockserver testcontainers --features testcontainers/blocking` | Rust 1.70, testcontainers 0.23 |
| [PHP](#php) | `mock-server/mockserver-testcontainers` (Packagist) | `composer require --dev mock-server/mockserver-testcontainers` | PHP 8.1 |

Each module also brings that language's client library with it. Of these, the Java module's own integration tests
run against this image in this project's CI ([Client compatibility](client-compatibility.md#tested-against-this-server)).

### Java

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-testcontainers</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

In Gradle, `testImplementation 'org.mock-server:mockserver-testcontainers:9.2.0'`. The module brings Testcontainers
and the Java client.

| Method | What it does |
| --- | --- |
| `getClient()` | a `MockServerClient` pointed at the container, made once and closed with it |
| `getEndpoint()`, `getSecureEndpoint()` | the HTTP and HTTPS base URLs, both on the one port |
| `getServerPort()` | the mapped port |
| `withServerPort(int)` | the port the server listens on inside the container |
| `withLogLevel(String)` | the log level, such as `DEBUG` |
| `withProperty(key, value)`, `withProperties(Map)` | any setting, by its environment variable's name (`MOCKSERVER_MAX_EXPECTATIONS`) |
| `withInitializationJson(String)` | copies a file of expectations from the host into the container and loads it at start-up |
| `withDnsPort(int)` | turns on DNS mocking and exposes its port over UDP |
| `withHttp3(int)` | turns on HTTP/3 and exposes its port over UDP |
| `withTransparentProxy()` | turns on transparent proxying and adds the `NET_ADMIN` capability; the redirect rules are yours to set |

To reach other containers, such as a message broker, use Testcontainers' own `withNetwork` and `withNetworkAliases`.

Testcontainers itself also has a module, `org.testcontainers:testcontainers-mockserver`, with the class
`org.testcontainers.mockserver.MockServerContainer`: one port, no helpers, and no client of its own. This project's
Java conformance suite runs it against this image, with the same image name and `asCompatibleSubstituteFor`:

```java
MockServerContainer container = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
container.start();
MockServerClient client = new MockServerClient(container.getHost(), container.getServerPort());
```

### JavaScript

`MockServerContainer.start(options)` takes `image`, `serverPort` and `env`, a map of the server's environment
variables. The started container gives `getUrl()` (also `getEndpoint()`), `getSecureEndpoint()`, `getHost()`,
`getPort()`, `getClient()`, the Node client pointed at it, and `stop()`. Types for TypeScript are included.

### Python

`MockServerContainer(image=...)` works as a context manager. It gives `get_url()`, `get_secure_url()`, `get_host()`,
`get_port()` and `get_client()`, the Python client pointed at it.

| Method | What it does |
| --- | --- |
| `with_server_port(port)` | the port the server listens on inside the container |
| `with_log_level(level)` | sets `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | sets any of the server's environment variables |
| `with_initialization_json(path)` | loads expectations at start-up from a file at that path inside the container, which you mount or copy there |

### Ruby

`Testcontainers::MockServerContainer.new(image)` gives `client`, `endpoint`, `secure_endpoint`, `host` and
`server_port`; `stop` also closes the client.

| Method | What it does |
| --- | --- |
| `with_server_port(port)` | the port the server listens on inside the container |
| `with_log_level(level)` | sets `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | sets any of the server's environment variables |
| `with_initialization_json(path)` | mounts a file of expectations from the host and loads it at start-up |

### Go

`mockserver.Run(ctx, image, opts...)` takes the image and Testcontainers' `ContainerCustomizer` options, and returns
once `/mockserver/status` answers `200`. The container gives `URL(ctx)`, `ServerPort(ctx)` and `Client(ctx)`, the Go
client pointed at it; `Terminate(ctx)` removes it.

### .NET

`MockServerBuilder` builds the container; the started container gives `GetUrl()`, `GetSecureUrl()`,
`GetConnectionString()` (`host:port`), `GetMappedPort()` and `GetClient()`, the .NET client pointed at it.

| Method | What it does |
| --- | --- |
| `WithImage(string)` | the image: this server's, as above |
| `WithLogLevel(string)` | the log level |
| `WithMockServerProperty(key, value)` | any setting, as an environment variable |
| `WithPortBinding(hostPort, containerPort)` | a fixed host port instead of a random one |

### Rust

`MockServer::default()`, started with testcontainers' `SyncRunner` or, in Tokio tests, its `AsyncRunner`.
`testcontainers_mockserver::base_url(&container)` and `client(&container)` give the address and a client;
`async_base_url` and `async_client` are their async forms.

| Method | What it does |
| --- | --- |
| `with_name(name)`, `with_tag(tag)` | the image: this server's, as above (from `ImageExt`) |
| `with_env(key, value)` | sets any of the server's environment variables |
| `with_server_port(port)` | the port the server listens on inside the container |

### PHP

`new MockServerContainer($image)` gives, once started, `getEndpoint()`, `getSecureEndpoint()`, `getServerPort()` and
`getMockServerClient()`. Testcontainers' own `GenericContainer` methods (`withNetwork`, `withEnvironment` and the
others) are there too.

| Method | What it does |
| --- | --- |
| `withServerPort(int)` | the port the server listens on inside the container |
| `withLogLevel(string)` | sets `MOCKSERVER_LOG_LEVEL` |
| `withMockServerProperty(key, value)` | any setting, by its environment variable's name |
| `withInitializationJson(path)` | copies a file of expectations from the host into the container and loads it at start-up |
