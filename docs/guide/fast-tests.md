# Fast tests

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/fast-tests.md) · [中文](../i18n/zh/guide/fast-tests.md) · [Español](../i18n/es/guide/fast-tests.md)
<!-- languages:end -->

A test suite that uses mock-server is fast when it starts the server once and resets it between tests: the reset takes
milliseconds, a start takes as long as Docker needs to create a container. This page shows that pattern for Java,
JavaScript and Python, how to keep a server across local runs, how to bound its memory, and how Java tests can run it
with no container at all.

```mermaid
flowchart TD
    accTitle: One server per suite, reset before each test
    S[Suite starts] --> U[Start mock-server once]
    U --> R[PUT /mockserver/reset]
    R --> T[Test: create expectations, run, verify]
    T --> M{More tests?}
    M -->|yes| R
    M -->|no| X[Stop mock-server]
```

The examples mock an inventory service, as on [Getting started](getting-started.md): each test sets up its own answer
for `GET /inventory/42`.

## Start once, reset before each test

A **reset** removes every expectation and every recorded request, so the next test starts from an empty server. Reset
before each test rather than after it: a test that fails half-way, or a run you interrupted, then cannot leave
anything behind for the next one.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.testcontainers.containers.MockServerContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class InventoryClientTest {

    // static: one container for every test of the class
    @Container
    static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"));

    static MockServerClient mockServer;

    @BeforeAll
    static void connect() {
        mockServer = new MockServerClient(inventory.getHost(), inventory.getServerPort());
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @Test
    void reportsItemInStock() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // call the code under test with inventory.getEndpoint() as the inventory service's base URL
    }

    @Test
    void reportsItemSoldOut() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
        // ...
    }
}
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

// the server is started once for the whole run, for example as a CI service on port 1080
const mockServer = mockServerClient('localhost', 1080);

beforeEach(async () => {
  await mockServer.reset();
});

test('reports an item in stock', async () => {
  await mockServer.mockAnyResponse({
    httpRequest: { path: '/inventory/42' },
    httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
  });
  // call the code under test with http://localhost:1080 as the inventory service's base URL
});
```

**Python**

```python
import pytest
from mockserver import MockServerClient, HttpRequest, HttpResponse


@pytest.fixture(scope="session")
def mock_server():
    # the server is started once for the whole run, for example as a CI service on port 1080
    return MockServerClient("localhost", 1080)


@pytest.fixture(autouse=True)
def reset_mock_server(mock_server):
    mock_server.reset()


def test_reports_item_in_stock(mock_server):
    mock_server.when(HttpRequest(path="/inventory/42")).respond(
        HttpResponse(body='{"sku": "42", "inStock": 3}')
    )
    # call the code under test with http://localhost:1080 as the inventory service's base URL
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

The reset answers `200 OK`. After it, the server has no expectation, so the item is unknown again:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

When only part of the state should go, clear it selectively instead ([Clearing and
resetting](clearing-and-resetting.md)). When the tests of a suite run in parallel against one server, each needs its own
expectations and requests ([Running tests in parallel](running-tests-in-parallel.md)).

## Keep the server between local runs

While you edit and re-run tests, Testcontainers can keep the container from the previous run: call `withReuse(true)` on
the container and set `testcontainers.reuse.enable=true` in `~/.testcontainers.properties`
([Testcontainers reuse](https://java.testcontainers.org/features/reuse/)). A reused server still holds what the last
run left, which the reset before each test removes; with reuse, the first test of the run is the one that
clears it.

```java
@Container
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withReuse(true);
```

For JavaScript, Python and every other language, the same holds for a server you start yourself and leave running:
`docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1`, once, and a reset before each test.

## Run it without a container from Java

The [Java launcher](../java-launcher.md) is a `mockserver-netty` artifact whose `ClientAndServer` starts the
`mock-server` binary as a child process of the test JVM. No Docker daemon is involved, so nothing is created but the
process. Put it in place of `org.mock-server:mockserver-netty`:

```xml
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

It is built from this repository and not published yet: `make java-launcher` installs it into your local Maven
repository. It finds the binary through the `mockServer.binary` system property, then the `MOCK_SERVER_BINARY`
environment variable, then `mock-server` on the `PATH`.

Start the server on a free port, once for the class:

```java
import org.junit.jupiter.api.AfterAll;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void start() {
        mockServer = ClientAndServer.startClientAndServer(0); // 0: any free port
        // the code under test calls http://localhost:<mockServer.getLocalPort()>
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @AfterAll
    static void stop() {
        mockServer.stop();
    }
}
```

The JUnit 5 extension (`@MockServerSettings` from `mockserver-junit-jupiter`, with its own `mockserver-netty`
excluded in favour of the launcher) does the same start and stop for you; [Running the server](running.md) has its
options.

Which to choose:

| The Java launcher | A container |
| --- | --- |
| needs no Docker | needs Docker |
| starts a process, nothing else | creates a container on each cold start, unless reused |
| runs the binary built for the test machine | runs the image, the same on every machine |
| shares the test machine's network | has its own network, as in a multi-service integration test |
| Java only | every language |

Either way, a class callback runs as a [callback plugin](../callback-plugins.md), not in the test JVM.

## Bound its memory

The server keeps two things that grow: the **event log**, which holds the recorded requests and what the server did with
them, and the expectations. Each is bounded by a count, `maxLogEntries` and `maxExpectations`. Their defaults follow
from the memory the server may use: the container's memory limit when it has one, else the machine's memory. Without
a limit on a large machine they are 250,000 log entries and 15,000 expectations. So a memory limit on the container
also lowers the bounds:

```java
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withCreateContainerCmdModifier(cmd ->
        cmd.getHostConfig().withMemory(512 * 1024 * 1024L).withMemorySwap(512 * 1024 * 1024L));
```

To set a bound directly, give it as an environment variable, for example a log of 10,000 entries, which is plenty for
a suite that resets between tests:

```java
inventory.withEnv("MOCKSERVER_MAX_LOG_ENTRIES", "10000");
```

A heap size in `JAVA_TOOL_OPTIONS` (`-Xmx128m`) is read the same way: it sets the memory the defaults are taken from,
here 13,824 log entries and 11,059 expectations. Any other option in that variable has no effect, and the server warns
at start, naming each one. [Operations](operations.md) has the memory each entry takes, and the
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page the server's measured memory under load.

## Where to go next

| To | Read |
| --- | --- |
| know what happens at start and time it | [Start-up time](startup-time.md) |
| run the Testcontainers modules in other languages | [Testcontainers](testcontainers.md) |
| choose between the image, the binary, Helm and the Java launcher | [Running the server](running.md) |
| get the client for your language | [Clients](clients.md) |
