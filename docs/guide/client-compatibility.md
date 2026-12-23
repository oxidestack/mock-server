# Client compatibility

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/client-compatibility.md) · [中文](../i18n/zh/guide/client-compatibility.md) · [Español](../i18n/es/guide/client-compatibility.md)
<!-- languages:end -->

mock-server answers the REST API that MockServer's client libraries speak, so a suite keeps its client when it
moves. This page says which clients and versions this project's CI runs against this server, how the API itself is
held to MockServer's, and how to wire a client into each language's test framework so that every test starts with a
clean server.

## Tested against this server

These run on every change to this repository, against the server built from that change:

| Client | Version | What runs | Against |
| --- | --- | --- | --- |
| MockServer's Java client, `org.mock-server:mockserver-client-java` | 9.4.1 | this project's Java conformance suite (expectations, matching, actions, verification, clearing, initialization), each assertion also made against MockServer 9.4.1's image, through Testcontainers' module `org.testcontainers:testcontainers-mockserver` 2.0.5 | the image, on amd64 and on arm64 |
| MockServer's Testcontainers module, `org.mock-server:mockserver-testcontainers` | 9.4.1 | the module's own integration tests, unmodified, with this image in place of MockServer's | the image, on amd64 and on arm64 |
| MockServer's Java client, through MockServer's own test suites | 9.4.1 | MockServer 9.4.1's black-box integration tests, unmodified | the binary |
| MockServer's JUnit 4 rule, JUnit 5 extension, Spring test listener and Spring Boot starter | 9.4.1 | those modules' own tests, unmodified, with the [Java launcher](running.md#the-java-launcher) in place of `mockserver-netty` | the binary |

The API under the clients is held to MockServer's directly: every build replays scenarios recorded against
MockServer's 9.4.1 image, pinned by digest, and compares this server's answers with the recorded ones. A client in
any language that sends those requests gets those answers.

### The client versions

A second set of runs takes each client library and each Testcontainers module, at several versions, through one
small scenario: reset the server, create an expectation, send a matching request with the language's own HTTP
client, verify it, clear it, reset. The scenario runs against this project's image and, as a control, against
MockServer 9.4.1's image, each on a fresh container, on a GitHub-hosted amd64 runner
([`tools/clients/`](../../tools/clients/README.md); the workflow is `.github/workflows/clients.yml`, started by hand
and weekly). Each cell reads `this image / MockServer's image`; `pass` means the scenario completed, `fail` that it
did not, and a dash that the client has no release of that line.

| Client | 5.x | 9.1.0 | 9.2.0 | 9.3.0 | 9.4.0 | 9.4.1 |
| --- | --- | --- | --- | --- | --- | --- |
| Java client, `mockserver-client-java` | 5.15.0: fail / fail | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| Java client with [`reportedVersion`](configuration.md#reported-version) set, `MOCKSERVER_REPORTED_VERSION` = the client's version | 5.15.0: pass / fail | pass / fail | pass / fail | pass / fail | — | pass / pass |
| `mockserver-testcontainers` | — | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| Testcontainers 1.x module, `org.testcontainers:mockserver` 1.21.4 | — | — | — | — | pass / pass | — |
| Testcontainers 2.x module, `org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | — | — | — | pass / pass |
| JavaScript / Node, `mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Python, `mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby, `mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |

The two Testcontainers modules of Testcontainers itself start the container and are driven here by the 9.4.1 Java
client. Measured on 2026-12-23 by one run of the `Clients` workflow, 51281188061, for every cell.

The row with `reportedVersion` runs the same Java clients against this image with the setting equal to the client's own
version: each passes (`pass`), where MockServer's image, which has no such setting, refuses them (`fail`), except client 9.4.1, whose major and minor versions match the server's: 9.4.0 here, 9.4.1 in MockServer's image.

Every cell where MockServer's image passes, this image passes. Every `fail` is a `fail` of the control too, so none
is a difference between the two servers:

- **The Java client checks the server's version.** Client 5.15.0, 9.1.0, 9.2.0 and 9.3.0, and the
  `mockserver-testcontainers` module of the same versions, refuse a server of another major and minor version with
  `Client version "…" major and minor versions do not match server version "9.4.0"`. MockServer 9.4.0's own image
  answers the same, with 9.4.1. This image reports 9.4.0 until this project's own 9.4.1 release, and refuses the same
  clients. A suite that pins another client version, such as 5.15.0, needs a matching 9.4 client, or sets
  [`reportedVersion`](configuration.md#reported-version) (`MOCKSERVER_REPORTED_VERSION=5.15.0`) on this image, which
  MockServer's image cannot do ([Moving from MockServer](migrating.md#swap-the-image)).

The other clients send the same REST API and do not check the version; [`docs/divergences.md`](../divergences.md)
lists every known difference in the server's answers, whichever client sends the request. A cell proves that the
scenario's calls (reset, expectation, request, verify, clear) work, not every call the client has; the checks in the first table
and the recorded scenarios cover the API wider.

```mermaid
flowchart TD
    accTitle: What each check of CI runs against mock-server
    J[Java client 9.4.1] --> C[Conformance suite]
    T[mockserver-testcontainers 9.4.1] --> I[Its own integration tests]
    C --> IMG[The image, amd64 and arm64]
    I --> IMG
    U[MockServer 9.4.1 integration tests] --> BIN[The binary]
    L[JUnit and Spring modules 9.4.1 on the Java launcher] --> BIN
    S[Recorded scenarios from MockServer's 9.4.1 image] --> BIN
```

## Versions

A client of version 9.4.0 or 9.4.1 matches the server: the release this server's version names, or the patch after it. The Java client refuses any other
major and minor version ([the client versions](#the-client-versions)); the other clients do not check. The Java test integrations
need Java 17 and the `jakarta` namespace, which means Spring Boot 3 or later
([Spring Boot versions](running.md#spring-boot-versions)). Where to get each client is on [Clients](clients.md).

## A clean server for every test

The pattern is the same in every language: one server for the whole run, and a reset before each test, so that one
test's expectations never answer another's requests and its requests never count in another's verifications. Each
example below tests an inventory client: it sets up `GET /inventory/42`, runs the code under test, and verifies the
call. The server is on `localhost:1080` ([Running the server](running.md) starts it).

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.junit.jupiter.MockServerSettings;
import org.mockserver.verify.VerificationTimes;

@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {

    @Test
    void readsTheStockLevel(MockServerClient mockServer) {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // run the inventory client against http://localhost:1080

        mockServer.verify(request().withPath("/inventory/42"), VerificationTimes.exactly(1));
    }
}
```

The JUnit 5 extension starts the server and resets it before each test
([JUnit 5 extension](running.md#running-via-a-junit-5-test-extension)); with Testcontainers, call
`mockServer.reset()` in a `@BeforeEach` method instead.

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

describe('inventory client', () => {
  it('reads the stock level', async () => {
    await using mockServer = mockServerClient('localhost', 1080);

    await mockServer.mockSimpleResponse('/inventory/42', { sku: '42', inStock: 3 }, 200);

    // run the inventory client against http://localhost:1080

    await mockServer.verify({ path: '/inventory/42' }, 1, 1);
  });
});
```

The client is disposable: at the end of the scope, `await using` resets the server and closes the WebSockets that
callbacks opened, so the test process can exit. It needs Node.js 20 or TypeScript 5.2 or later; elsewhere, call
`mockServer.reset()` in an `afterEach` hook, which does the same. `mockServer.close()` closes the WebSockets without
a reset.

**Python**

```python
# conftest.py
import pytest
from mockserver import MockServerClient


@pytest.fixture()
def mock_server():
    with MockServerClient("localhost", 1080) as client:
        client.reset()
        yield client
        client.reset()
```

```python
# test_inventory.py
from mockserver import HttpRequest, HttpResponse, VerificationTimes


def test_reads_the_stock_level(mock_server):
    mock_server.when(
        HttpRequest.request("/inventory/42").with_method("GET")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}', status_code=200)
    )

    # run the inventory client against http://localhost:1080

    mock_server.verify(HttpRequest.request("/inventory/42"), VerificationTimes.exactly(1))
```

**Ruby**

```ruby
# spec/spec_helper.rb
require 'mockserver/rspec'
```

```ruby
# spec/inventory_client_spec.rb
RSpec.describe InventoryClient, :mockserver do
  it 'reads the stock level' do
    mockserver.when(
      MockServer::HttpRequest.request(path: '/inventory/42').with_method('GET')
    ).respond(
      MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}', status_code: 200)
    )

    # run the inventory client against http://localhost:1080

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/inventory/42'),
      times: MockServer::VerificationTimes.exactly(1)
    )
  end
end
```

An example group tagged `:mockserver` gets a `mockserver` client, reset before and after each example. It connects
to `127.0.0.1:1080`; the `MOCKSERVER_HOST` and `MOCKSERVER_PORT` environment variables, or a `mockserver_host` or
`mockserver_port` `let`, change that.

**Go**

```go
package inventory_test

import (
    "testing"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    client := mockserver.NewMockServerT(t, "localhost", 1080)

    if _, err := client.When(
        mockserver.Request().Method("GET").Path("/inventory/42"),
    ).Respond(
        mockserver.Response().StatusCode(200).Body(`{"sku": "42", "inStock": 3}`),
    ); err != nil {
        t.Fatal(err)
    }

    // run the inventory client against http://localhost:1080

    if err := client.Verify(mockserver.Request().Path("/inventory/42"), mockserver.ExactlyTimes(1)); err != nil {
        t.Fatal(err)
    }
}
```

`NewMockServerT` registers a `t.Cleanup` that resets the server when the test and its sub-tests end;
`MockServerT(t, client)` does the same for a client you already have.

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;
using Xunit;

public class InventoryClientTests : IAsyncLifetime
{
    private readonly MockServerClient mockServer = new("localhost", 1080);

    public Task InitializeAsync() => mockServer.ResetAsync();

    public async Task DisposeAsync()
    {
        await mockServer.ResetAsync();
        mockServer.Dispose();
    }

    [Fact]
    public async Task ReadsTheStockLevel()
    {
        mockServer
            .When(HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"))
            .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // run the inventory client against http://localhost:1080

        await mockServer.VerifyAsync(
            HttpRequest.Request().WithPath("/inventory/42"),
            VerificationTimes.ExactlyTimes(1));
    }
}
```

xUnit makes a new instance of the class for each test, so `InitializeAsync` resets the server before every test.

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

#[test]
fn reads_the_stock_level() {
    let client = ClientBuilder::new("localhost", 1080).build().unwrap();
    client.reset().unwrap();

    client
        .when(HttpRequest::new().method("GET").path("/inventory/42"))
        .respond(HttpResponse::new().status_code(200).body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // run the inventory client against http://localhost:1080

    client
        .verify(HttpRequest::new().path("/inventory/42"), VerificationTimes::exactly(1))
        .unwrap();
}
```

The Rust client has no fixture of its own: reset at the start of each test. With a container per test, the
Testcontainers module's `testcontainers_mockserver::client(&container)` gives a client pointed at it
([Testcontainers](testcontainers.md#rust)).

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testing\MockServerTestTrait;
use MockServer\VerificationTimes;
use PHPUnit\Framework\TestCase;

final class InventoryClientTest extends TestCase
{
    use MockServerTestTrait;

    protected function setUp(): void
    {
        $this->setUpMockServer();
    }

    protected function tearDown(): void
    {
        $this->tearDownMockServer();
    }

    public function testReadsTheStockLevel(): void
    {
        $this->mockServer
            ->when(HttpRequest::request()->method('GET')->path('/inventory/42'))
            ->respond(HttpResponse::response()->statusCode(200)->body('{"sku": "42", "inStock": 3}'));

        // run the inventory client against http://localhost:1080

        $this->mockServer->verify(HttpRequest::request()->path('/inventory/42'), VerificationTimes::exactly(1));
    }
}
```

The trait connects `$this->mockServer` to the server that the `MOCKSERVER_URL` environment variable names, for
example `http://localhost:1080`, and resets it in `setUpMockServer()` and `tearDownMockServer()`.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Without a client, a test harness sends this request before each test.

<!-- /tabs -->
