# Fast tests

There is a clear performance hierarchy for a mock server in tests. The biggest win is **architectural**: start one
container per suite and call `client.reset()` between tests — this brings the per-test cost down to milliseconds
whatever the container's start-up time. The next step for JVM tests is **avoiding the container**: the
[Java launcher](../java-launcher.md) starts the server as a process from the test, with no Docker. Start-up options of
the runtime itself matter only after those two, and with this server there are none to pick: it is one native binary.

The examples below use MockServer's Java Testcontainers module ([Testcontainers](testcontainers.md)); the same suite-scoped container and
reset-between-tests pattern applies to every language MockServer's Testcontainers modules support.

## Start-up is fast

The image is the `mock-server` binary in an otherwise empty (`scratch`) image: there is no JVM to start and nothing to
warm up. If start-up appears to take several seconds, check that the wait strategy in use polls for readiness rather
than sleeping for a fixed interval, and that the image is already pulled. [Start-up time](startup-time.md) says what
happens at start and how to measure it on your machine.

## One container per suite, reset between tests

The most effective way to keep tests fast is to start a single container once for the whole test class (or suite) and
call `client.reset()` between tests. `reset()` clears all expectations and recorded requests in milliseconds, giving the
same isolation as a fresh container without paying the start-up cost on every test. The image is declared a substitute
for MockServer's, which MockServer's `MockServerContainer` checks for:

```java
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.testcontainers.containers.MockServerContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

@Testcontainers
class SuiteReuseExampleTest {

    @Container
    static MockServerContainer mockServer = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"));

    static MockServerClient client;

    @BeforeAll
    static void startClient() {
        client = new MockServerClient(mockServer.getHost(), mockServer.getServerPort());
    }

    @AfterEach
    void resetBetweenTests() {
        client.reset(); // clears expectations and recorded requests in milliseconds
    }

    @Test
    void shouldMockFirstEndpoint() {
        client
            .when(request().withPath("/first"))
            .respond(response().withBody("one"));
        // point the system under test at mockServer.getEndpoint()
    }

    @Test
    void shouldMockSecondEndpoint() {
        client
            .when(request().withPath("/second"))
            .respond(response().withBody("two"));
        // point the system under test at mockServer.getEndpoint()
    }
}
```

> [!NOTE]
> MockServer's page uses the container class of its own module, `org.mockserver.testcontainers.MockServerContainer`,
> and its `getClient()`; the Testcontainers project's `org.testcontainers.containers.MockServerContainer` above takes
> the same image. Either works with this server once the image is declared a substitute.

Testcontainers' [reuse feature](https://java.testcontainers.org/features/reuse/) (`withReuse(true)` on the container,
plus `testcontainers.reuse.enable=true` in `~/.testcontainers.properties`) keeps the container alive across test runs.
Combined with `client.reset()` between tests, this removes the start-up cost entirely while you iterate locally. When
using `withReuse(true)`, also call `client.reset()` at the start of the suite (for example in `@BeforeAll`) so any
state left behind by an aborted earlier run is cleared before the first test executes.

The same `reset` over the REST API:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/reset"
```

## Bounding memory

> [!WARNING]
> **Differs from MockServer.** MockServer's image caps its JVM heap at 45% of the container memory limit and needs at
> least 512 MiB. This server has no heap and no fixed floor of that kind: what grows is the event log (about 4.6 KiB
> a retained entry) and the expectations, each bounded by a count ([Operations](operations.md#memory)).

Setting a container memory limit is still the way to control the server's footprint in your test environment: the
defaults of `maxLogEntries` and `maxExpectations` are derived from it as MockServer's are from the heap that limit gives
its JVM, so a smaller limit keeps fewer log entries. The [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/)
page has the measured memory, under a 1 GiB limit, with its machine and load.

```java
// Limit the container to 512 MiB of memory
MockServerContainer mockServer = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withCreateContainerCmdModifier(cmd ->
        cmd.getHostConfig().withMemory(512 * 1024 * 1024L).withMemorySwap(512 * 1024 * 1024L));
```

To set the bound directly, give the log's size:

```java
MockServerContainer mockServer = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.0-rc.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withEnv("MOCKSERVER_MAX_LOG_ENTRIES", "10000");
```

> [!NOTE]
> **Only in this server.** An explicit heap in `JAVA_TOOL_OPTIONS` (`-Xmx128m`), the way MockServer's page sets its
> heap, starts no JVM here, but it is read as MockServer's image would read it: the `maxLogEntries` and
> `maxExpectations` defaults follow from that heap (with `-Xmx128m`, 13,824 log entries and 11,059 expectations
> instead of 250,000 and 15,000). Other JVM flags are accepted and ignored, and the server says so at start.

## Fastest option for Java tests: no container

> [!WARNING]
> **Differs from MockServer.** MockServer runs inside the test JVM, from `mockserver-netty`. This server is not a Java
> library: the [Java launcher](../java-launcher.md) is a drop-in `mockserver-netty` whose `ClientAndServer` starts the
> `mock-server` binary as a child process, so no Docker is needed and the API is the same.

For JVM test suites, starting the server from the test is faster than a container, because no Docker daemon
round-trip is needed. There are two ways to do it:

- **Programmatic start** — add the launcher in place of `mockserver-netty` as a test dependency and call
  `ClientAndServer.startClientAndServer(0)`. The server starts on a random free port.
- **JUnit 5 extension** — add MockServer's `mockserver-junit-jupiter` with `mockserver-netty` excluded, plus the
  launcher, and annotate the test class with `@MockServerSettings` (which already includes
  `@ExtendWith(MockServerExtension.class)`). The extension starts the server before any tests run and stops it after
  all tests complete. [Running the server](running.md) covers the extension's options.

**Maven**

```xml
<!-- JUnit 5 extension, with the launcher in place of mockserver-netty -->
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-junit-jupiter</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>

<!-- the launcher: the same ClientAndServer, starting the binary -->
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

The launcher is built from this repository (`make java-launcher` installs it into your local Maven repository); it is
not published yet, and its coordinates above are the local ones.

**Programmatic start (random port, no Docker):**

```java
import org.mockserver.integration.ClientAndServer;

// Starts the mock-server binary as a process — no Docker required.
// Pass 0 to let the server pick a free port.
ClientAndServer client = ClientAndServer.startClientAndServer(0);
int port = client.getLocalPort();

// … set up expectations and run tests …

client.stop();
```

**Trade-offs**

| Java launcher (process) | Testcontainers |
| --- | --- |
| No Docker required | Requires Docker |
| No container to create: only the process starts | Container creation on each cold start (or none with reuse) |
| The binary runs on the test machine, so it must be built for it | Full network isolation — the server runs in its own container |
| Java class callbacks need a [callback plugin](../callback-plugins.md), as in a container | Required for non-JVM languages; preferred for multi-service integration tests where network isolation matters |

## Runtime-level start-up options

> [!WARNING]
> **Not in this server.** MockServer offers a choice of runtime here: its standard image with a class-data-sharing
> archive, an `-aot` image with a Project Leyden AOT cache (`MockServerContainer.aotImage()`, `docker/aot/Dockerfile`),
> and an explanation of why it ships no GraalVM native image. This server is a native binary, with one image and
> nothing to choose: the `-aot` tags and `aotImage()` name MockServer's image, not this one.

### Project Leyden AOT cache (JDK 25, JEP 483/514)

MockServer's `-aot` image trains a JVM class-metadata cache into the image at build time. There is no class metadata
to cache in a native binary, so this server has no counterpart.

### GraalVM native-image

MockServer does not ship a native image because it loads user-supplied Java classes at run time: class callbacks,
expectation initializers and custom matchers. This server is native and loads no Java classes: a class callback runs as
a [callback plugin](../callback-plugins.md), and an initializer is a JSON file ([Initializing expectations](initializing-expectations.md)).

## The bottom line

Whichever way you run it, the suite-scoped container plus `client.reset()` pattern described above brings the per-test
cost down to milliseconds — and that outweighs any start-up optimisation by a wide margin. For JVM tests that need no
network isolation, the [Java launcher](../java-launcher.md) removes the container altogether.

## See also

- [Testcontainers](testcontainers.md) — MockServer's Testcontainers modules for Java, .NET, Node.js, Python, Rust and Go, with this image
- [Start-up time](startup-time.md) — what happens at start, the built-in warm-up and how to measure it
- [Running the server](running.md) — every way to run it: the image, the binary, Helm, the Java launcher and Testcontainers
- [Clients](clients.md) — MockServer's typed client libraries for every supported language

---

*Derived from MockServer's documentation, [Fast Tests: Startup Time, Memory and Reuse](https://www.mock-server.com/mock_server/fast_tests.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
