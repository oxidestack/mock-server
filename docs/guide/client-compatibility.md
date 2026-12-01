# Client compatibility

MockServer has clients in eight languages, and this server answers the REST API they speak. All eight cover the core
of the control plane (expectations, verification, clear and reset, retrieve); they differ in their higher-level
features. This page says which clients are tested against this server today, lists the clients' features as
MockServer documents them, and shows each language's idiomatic test fixture.

## Tested against this server

What runs against this server, with the versions named, on every change (the CI workflow,
`.github/workflows/ci.yml`, and its image job, `tools/ci/image-job.sh`):

| Client | Version | What runs | Against |
| --- | --- | --- | --- |
| MockServer's Java client, `org.mock-server:mockserver-client-java` | 9.2.0 | the conformance suite (`conformance/java`): expectations, matching, actions, verification, clearing, initialisation, through Testcontainers' `testcontainers-mockserver` 2.0.5 module, each assertion also against MockServer 9.2.0's image | the image, on amd64 and arm64 |
| MockServer's Java client, through MockServer's own test suites | 9.2.0 | MockServer 9.2.0's black-box integration tests, unmodified (`conformance/upstream`, target `rs-process`) | the binary |
| MockServer's JUnit 4 rule, JUnit 5 extension, Spring test listener and Spring Boot starter | 9.2.0 | those modules' own tests, unmodified, with the [Java launcher](../java-launcher.md) in place of `mockserver-netty` | the binary |

Beside the clients, the REST API itself is checked against MockServer's: the recorded scenarios of `tests/scenarios`
replay requests against this server and compare its answers with those of the MockServer image `oracle.env` pins
(9.2.0, by digest). A client of any language that sends those requests gets those answers.

Not run against this server yet, so untested: MockServer's Node, Python, Ruby, Go, .NET, Rust and PHP clients, their
Testcontainers modules, MockServer's own Java Testcontainers module (`org.mock-server:mockserver-testcontainers`),
and every client version other than 9.2.0. They speak the same REST API, and nothing known stops them; no run of
theirs against this server is recorded.

## Capability matrix

The features of MockServer's clients, as MockServer documents them for its 9.2.0 release. The server-side features
behind them are this server's; whether each client drives them against this server is tested as the
[section above](#tested-against-this-server) says, no more.

**Key:** ✅ supported · — not available

| Feature | [Java](#java) | [Node](#node) | [Python](#python) | [Ruby](#ruby) | [Go](#go) | [.NET](#net) | [Rust](#rust) | [PHP](#php) |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Expectations (create, upsert) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Verify requests | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| OpenAPI expectations | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| LLM mock builder ([LLM response mocking](llm-response-mocking.md)) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| MCP mock builder (*Protocol mocking for AI*) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| [Test fixture, auto-cleanup](#using-the-server-in-tests-per-language-fixtures) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ✅ |
| `retrieveAsCode` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| [Testcontainers module](testcontainers.md) | ✅ | ✅ | ✅ | — | ✅ | ✅ | ✅ | — |
| Load scenario (start, status, stop) ([Load injection](load-injection.md)) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

Notes on some cells:

- **Rust, test fixture:** the Rust client has no reset helper of its own. Use the Testcontainers module and call
  `client.reset()` at the start of each test.
- **Ruby and PHP, Testcontainers:** the matrix is MockServer's as it documents it on this page; its
  [Testcontainers page](testcontainers.md#ruby) also lists modules for Ruby and PHP.

## Using the server in tests: per-language fixtures

The snippets below wire the server into each language's test framework, so that recorded requests, expectations and
logs are reset between tests and connections are closed. They are MockServer's, and point at a server on
`localhost:1080`, which [Running the server](running.md) starts.

### Java

JUnit 5, `@ExtendWith(MockServerExtension.class)`. The `mockserver-junit-jupiter` module provides a JUnit 5 extension
that starts a `ClientAndServer` and injects a `MockServerClient` into each test method. With the Java launcher in place
of `mockserver-netty`, it starts this server ([Running the server](running.md#running-via-a-junit-5-test-extension)
gives the dependencies):

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.junit.jupiter.MockServerExtension;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

@ExtendWith(MockServerExtension.class)
class PaymentServiceTest {

    @Test
    void returnsPaymentConfirmation(MockServerClient client) {
        client.when(
            request().withMethod("POST").withPath("/payments")
        ).respond(
            response().withStatusCode(201).withBody("{\"id\":\"pay_001\"}")
        );

        // point your app's base URL at http://localhost:1080
        // ... call the system under test ...

        client.verify(request().withPath("/payments"));
    }
}
```

For JUnit 4, use `mockserver-junit-rule` and a field `@Rule MockServerRule rule = new MockServerRule(this)`.

### Node

Node and TypeScript, `await using` (`Symbol.asyncDispose`). The Node client implements `Symbol.asyncDispose`, so a
runtime with TC39 explicit resource management (Node.js 20 and later, TypeScript 5.2 and later) can `await using` it to
reset the server when the test's scope ends. Disposing the client also closes the WebSockets its callbacks and
breakpoints opened, so the test process can exit:

```javascript
import { mockServerClient } from 'mockserver-client';

describe('payment service', () => {
    it('records a payment request', async () => {
        await using client = mockServerClient('localhost', 1080);

        await client.mockSimpleResponse('/payments', { id: 'pay_001' }, 201);

        // point your app's base URL at http://localhost:1080
        // ... call the system under test ...

        await client.verify({ path: '/payments' }, 1, 1);
        // client[Symbol.asyncDispose]() fires automatically on scope exit
    });
});
```

On a runtime without `Symbol.asyncDispose`, call `client.reset()` in an `afterEach` hook instead; it closes those
WebSockets too. To close them without resetting the server, call `client.close()`.

### Python

A pytest `conftest.py` fixture. A session-scoped fixture finds the server, and a test-scoped one gives each test a
client, reset before and after. In `conftest.py`:

```python
import os
import pytest
from mockserver import MockServerClient


@pytest.fixture(scope="session")
def mockserver_url():
    host = os.environ.get("MOCKSERVER_HOST", "localhost")
    port = int(os.environ.get("MOCKSERVER_PORT", "1080"))
    yield host, port


@pytest.fixture()
def mockserver_client(mockserver_url):
    host, port = mockserver_url
    with MockServerClient(host, port) as client:
        client.reset()
        yield client
        client.reset()
```

In a test:

```python
from mockserver import HttpRequest, HttpResponse, VerificationTimes

def test_payment(mockserver_client):
    mockserver_client.when(
        HttpRequest.request("/payments").with_method("POST")
    ).respond(
        HttpResponse.response('{"id":"pay_001"}', status_code=201)
    )

    # ... call the system under test ...

    mockserver_client.verify(
        HttpRequest.request("/payments"),
        VerificationTimes.at_least(1)
    )
```

### Ruby

An RSpec shared context, the `:mockserver` tag. Requiring `mockserver/rspec` from `spec_helper.rb` registers a shared
context. An example group tagged `:mockserver` gets a memoised `mockserver` client, reset before and after each example:

```ruby
# spec_helper.rb
require 'mockserver/rspec'
```

```ruby
# spec/payment_service_spec.rb
RSpec.describe PaymentService, :mockserver do
  # Override host/port if needed:
  # let(:mockserver_host) { 'localhost' }
  # let(:mockserver_port) { 1080 }

  it 'sends a POST to /payments' do
    mockserver.when(
      MockServer::HttpRequest.request(path: '/payments').with_method('POST')
    ).respond(
      MockServer::HttpResponse.response(body: '{"id":"pay_001"}', status_code: 201)
    )

    # ... call the system under test ...

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/payments'),
      times: MockServer::VerificationTimes.at_least(1)
    )
  end
end
```

The host and port default to `127.0.0.1:1080`; the `MOCKSERVER_HOST` and `MOCKSERVER_PORT` environment variables, or a
`mockserver_host` or `mockserver_port` `let` in the example group, change them.

### Go

`MockServerT` and `t.Cleanup`. `mockserver.NewMockServerT(t, host, port)` makes a client and registers a `t.Cleanup`
that calls `Reset()` when the test (and its sub-tests) end. `MockServerT(t, client)` attaches the clean-up to a client
you have:

```go
package payment_test

import (
    "testing"
    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func TestPayment(t *testing.T) {
    client := mockserver.NewMockServerT(t, "localhost", 1080)

    client.When(
        mockserver.Request().Method("POST").Path("/payments"),
    ).Respond(
        mockserver.Response().StatusCode(201).Body(`{"id":"pay_001"}`),
    )

    // ... call the system under test ...

    client.Verify(mockserver.Request().Path("/payments"), mockserver.AtLeast(1))
    // client.Reset() runs automatically via t.Cleanup when the test ends
}
```

### .NET

`MockServerFixture`, `IAsyncLifetime`. `MockServerFixture`, in the `MockServer.Client.IntegrationTests` namespace,
implements xUnit's `IAsyncLifetime`. A test class derived from it gets a `Client` property, reset before and after the
class runs. Set `MOCKSERVER_URL` (for example `http://localhost:1080`) before the tests run:

```csharp
using MockServer.Client.IntegrationTests;
using MockServer.Client;
using MockServer.Client.Models;
using Xunit;

public class PaymentServiceTests : MockServerFixture
{
    [SkippableFact]
    public async Task RecordsPaymentRequest()
    {
        SkipIfNoServer(); // skip gracefully when MOCKSERVER_URL is not set

        Client!.When(
            HttpRequest.Request().WithMethod("POST").WithPath("/payments")
        ).Respond(
            HttpResponse.Response().WithStatusCode(201).WithBody("{\"id\":\"pay_001\"}")
        );

        // ... call the system under test ...

        await Client.VerifyAsync(
            HttpRequest.Request().WithPath("/payments"),
            VerificationTimes.AtLeastTimes(1)
        );
    }
}
```

### Rust

The Rust client has no test fixture helper: reset by hand. Start a container of
the server with the [Testcontainers module](testcontainers.md#rust), and call `client.reset()` at the start of each
test. The module's image is MockServer's unless you name this one, as here:

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};
use testcontainers::runners::SyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer as MockServerImage;

#[test]
#[ignore = "requires Docker"]
fn records_payment_request() {
    let container = MockServerImage::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.0-rc.1")
        .start()
        .unwrap();
    let base_url = testcontainers_mockserver::base_url(&container);
    let client = ClientBuilder::from_base_url(&base_url).build().unwrap();

    client.reset().unwrap();

    client.when(HttpRequest::new().method("POST").path("/payments"))
        .respond(HttpResponse::new().status_code(201).body(r#"{"id":"pay_001"}"#))
        .unwrap();

    // ... call the system under test ...

    client.verify(
        HttpRequest::new().path("/payments"),
        VerificationTimes::at_least(1),
    ).unwrap();
    // container is dropped here -- MockServer stops automatically
}
```

### PHP

PHPUnit, `MockServerTestTrait`. Mix `MockServer\Testing\MockServerTestTrait` into a PHPUnit test case and call its
lifecycle helpers from `setUp()` and `tearDown()`. The trait gives `$this->mockServer`, a reset client. Set
`MOCKSERVER_URL` (for example `http://localhost:1080`) before the tests run:

```php
use MockServer\Testing\MockServerTestTrait;
use PHPUnit\Framework\TestCase;

final class PaymentServiceTest extends TestCase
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

    public function testRecordsPaymentRequest(): void
    {
        $this->mockServer->when(
            \MockServer\HttpRequest::request()->method('POST')->path('/payments')
        )->respond(
            \MockServer\HttpResponse::response()->statusCode(201)->body('{"id":"pay_001"}')
        );

        // ... call the system under test ...

        $this->mockServer->verify(
            \MockServer\HttpRequest::request()->path('/payments'),
            \MockServer\VerificationTimes::atLeast(1)
        );
    }
}
```

---

*Derived from MockServer's documentation, [Client Capability Matrix and Test Usage](https://www.mock-server.com/mock_server/client_compatibility.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
