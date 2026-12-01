# Running the server

Every way to run mock-server: its image, its binary, Docker Compose, its Helm chart, MockServer's Java entry points
through the Java launcher, and Testcontainers. Pick the one that fits your environment; every one serves mocks and the
proxy on one port, `1080` by default.

The fastest is a single command:

```sh
# Docker: nothing else to install
docker run -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1

# the binary, built from this repository or copied out of the image (Installation)
mock-server run -p 1080
```

Confirm it is up; the status endpoint answers `200` once the server is ready:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

> [!WARNING]
> **Not in this server.** MockServer's other one-line starts, `npx -p mockserver-node mockserver run -p 1080` and
> `brew install mockserver && mockserver run -p 1080`, download and run Java MockServer; neither has a package of
> this server.

## Ways to run it

The server can be run:

- programmatically, through MockServer's **Java API**, in a `@Before` or `@After` method
  ([Client API](#client-api-starting-and-stopping)), with the Java launcher;
- through a **JUnit 4 `@Rule`**, a `@Rule` field of a JUnit 4 test ([JUnit 4 rule](#running-via-a-junit-4-rule));
- through a **JUnit 5 extension**, a class annotated `@ExtendWith`
  ([JUnit 5 extension](#running-via-a-junit-5-test-extension));
- through a **Spring test execution listener**, a class annotated `@MockServerTest`
  ([Spring](#running-via-a-spring-testexecutionlistener));
- as a **Docker container**, in any environment with Docker ([Docker container](#docker-container));
- through a **Helm chart**, in any Kubernetes cluster ([Helm chart](#helm-chart));
- from the **command line**, as a stand-alone process ([command line](#running-from-the-command-line));
- as a throwaway **Testcontainers** container, started and stopped by your test run ([Testcontainers](#testcontainers));
- as a shared, **centralised deployment**, used by several teams or CI pipelines ([Centralised deployment](centralised-deployment.md)).

Each serves the control plane (the REST API under `/mockserver/`) and the data plane (the requests your code sends)
on one port, over HTTP, HTTPS or SOCKS.

> [!WARNING]
> **Not in this server.** MockServer also runs in-process, without an HTTP server; as a Maven plugin; as a Node.js
> module and a Grunt plugin; as a deployable WAR; and as the binary bundle its Node, Python, Ruby, Go, .NET and Rust
> clients download. Each of those is Java MockServer. Each has its section below, saying what to use instead.

**Keeping tests fast:** [Fast tests](fast-tests.md) gives the patterns that keep a suite quick: one server per suite with a `reset`
between tests, container reuse, memory limits.

### Where to get it

- the **container image**, `quay.io/oxidestack/mock-server`, mirrored to `ghcr.io/oxidestack/mock-server`
  ([Installation](installation.md#run-the-image));
- the **Helm chart**, `oci://quay.io/oxidestack/charts/mock-server` ([Helm and Kubernetes](kubernetes.md));
- the **binary**, built from source ([Installation](installation.md#build-the-binary)) or copied out of the image
  ([Installation](installation.md#copy-the-binary-out-of-the-image));
- the **Java launcher**, a drop-in for `org.mock-server:mockserver-netty`, built from this repository
  (`make java-launcher`); it is not published yet.

You can also [build and run it from source](#build-and-run-from-source).

## Maven plugin

> [!WARNING]
> **Not in this server.** `org.mock-server:mockserver-maven-plugin` runs Java MockServer: its `start`, `stop` and `run`
> goals start `org.mockserver.netty.MockServer` inside Maven's JVM, and `runForked` forks
> `java org.mockserver.cli.Main`. A plugin's own dependencies cannot be swapped for the Java launcher, so the plugin
> cannot start this server. What the goals are for, a server around the `integration-test` phase, is covered by:
>
> - Testcontainers' `MockServerContainer` with this image, per test class ([Testcontainers](testcontainers.md));
> - the Java launcher behind `ClientAndServer`, `MockServerRule` or `@MockServerSettings` in the test JVM
>   ([Client API](#client-api-starting-and-stopping));
> - the binary itself, started by the build: it is a static executable with MockServer's command line
>   (`mock-server -serverPort 1080`).
>
> The plugin's `initializationJson` is the server's `-Dmockserver.initializationJsonPath`. Its `initializationClass`
> is a Java class, which the binary cannot load: set expectations from the test, or use a JSON initialiser
> ([Initializing expectations](initializing-expectations.md)).

What the plugin offers, for reference: the goals `start` (start, do not block, stop when the build ends), `stop`,
`run` (start and block), `runForked` (a forked JVM that outlives the build) and `stopForked`, configured with
`serverPort`, `proxyRemotePort`, `proxyRemoteHost`, `timeout`, `logLevel`, `skip` and `initializationClass`; a
`StopMockServerTestListener` for surefire stops a server when tests fail.

## Client API: starting and stopping

MockServer's Java API starts a server and a client together. With the Java launcher in place of `mockserver-netty`,
the same classes start this server as a process behind that API: the launcher is a drop-in for
`org.mock-server:mockserver-netty` ([the Java launcher](../java-launcher.md)).

`make java-launcher` builds it and installs it into the local Maven repository (it is not published yet). Exclude
`mockserver-netty` from the MockServer artifact you depend on, and add the launcher:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

The launcher finds the binary through the `mockServer.binary` system property, then the `MOCK_SERVER_BINARY`
environment variable, then `mock-server` on `PATH`.

> [!WARNING]
> **Differs from MockServer.** The shaded `*-no-dependencies` artifacts (`mockserver-netty-no-dependencies`,
> `mockserver-junit-jupiter-no-dependencies` and the others) bundle MockServer's own `ClientAndServer`, which an
> exclusion cannot remove. Use the unshaded artifact (`mockserver-junit-jupiter`, `mockserver-junit-rule`,
> `mockserver-spring-test-listener`) with `mockserver-netty` excluded instead. See [the divergences](../divergences.md) ("In-JVM entry points").

To start the server, use one of the factory methods, such as `ClientAndServer.startClientAndServer`. Add the import:

```java
import static org.mockserver.integration.ClientAndServer.startClientAndServer;
```

a field:

```java
private ClientAndServer mockServer;
```

start the server and client when appropriate, for example in a `@Before` method:

```java
@Before
public void startMockServer() {
    mockServer = startClientAndServer(1080);
}
```

and stop them, for example in an `@After` method:

```java
@After
public void stopMockServer() {
    mockServer.stop();
}
```

`stop()` stops the process; a JVM that exits stops it through a shutdown hook.

> [!WARNING]
> **Differs from MockServer.** Methods that read an in-JVM server's internals throw `UnsupportedOperationException`
> with the launcher: `getDnsPort`, `registerListener`, `setLogEventListener`, `getScheduler`, `getRequestsInFlight`.
> With [DNS mocking](configuration.md) on, set `mockserver.dnsPort` yourself and use that port. A `Configuration`
> object reaches the process as `-Dmockserver.*` properties, so a field with no property form (one that holds a Java
> object) throws when passed. See [the Java launcher](../java-launcher.md) and
> [the divergences](../divergences.md) ("In-JVM entry points").

MockServer's [example project](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java) has a
test, `BooksPageIntegrationTest`, that uses this API end to end.

## In-process, without an HTTP server

> [!WARNING]
> **Not in this server.** MockServer's `InProcessMockServer` handles requests as Java method calls, without opening a
> port (for an AWS Lambda handler, or an HTTP adapter tested without network I/O). It is part of MockServer's
> `mockserver-core`, and runs Java MockServer in your JVM. This server is a process: use the Java launcher's
> `ClientAndServer` and send requests over the loopback interface, or run the image.

## Running via a JUnit 4 @Rule

`MockServerRule` starts the server, **for both mocking and proxying**, on a free port before any test runs, and stops it
after the tests have finished. With the Java launcher on the class path, it starts this server.

A `MockServerClient` is assigned to any field of the test of type `org.mockserver.client.MockServerClient`;
`getClient()` on the rule also returns one.

```java
@Rule
public MockServerRule mockServerRule = new MockServerRule(this);

private MockServerClient mockServerClient;
```

Add the rule's module, without its `mockserver-netty`, and the launcher:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-junit-rule</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

Any test method can then use the `mockServerClient` field to
[create expectations](getting-started.md#tell-it-what-to-answer) or verify requests ([Verification](verification.md)).

The rule's constructors:

```java
/**
 * Start MockServer prior to test execution and stop MockServer after the tests have completed.
 * This constructor dynamically allocates a free port for MockServer to use.
 *
 * @param target an instance of the test being executed
 */
public MockServerRule(Object target);

/**
 * Start MockServer prior to test execution and stop MockServer after the tests have completed.
 * This constructor dynamically allocates a free port for MockServer to use.
 *
 * @param target an instance of the test being executed
 * @param perTestSuite indicates how many instances of MockServer are created
 *                     if true a single MockServer is created per JVM
 *                     if false one instance per test class is created
 */
public MockServerRule(Object target, boolean perTestSuite);
/**
 * Start the proxy prior to test execution and stop the proxy after the tests have completed.
 * This constructor dynamically create a proxy that accepts HTTP(S) requests on the specified port
 *
 * @param target an instance of the test being executed
 * @param port the HTTP(S) port for the proxy
 */
public MockServerRule(Object target, Integer... ports);

/**
 * Start the proxy prior to test execution and stop the proxy after the tests have completed.
 * This constructor dynamically create a proxy that accepts HTTP(S) requests on the specified port
 *
 * @param target an instance of the test being executed
 * @param perTestSuite indicates how many instances of MockServer are created
 *                     if true a single MockServer is created per JVM
 *                     if false one instance per test class is created
 * @param port the HTTP(S) port for the proxy
 */
public MockServerRule(Object target, boolean perTestSuite, Integer... ports);
```

`mockServerRule.getPort()` gives the HTTP(S) port. `getDnsPort()` reads an in-JVM server's internals, and throws with
the launcher ([Client API](#client-api-starting-and-stopping)).

**Reducing the in-memory stores (optional).** Each server keeps an event log and an expectation store whose default
sizes are derived from the heap MockServer would have (up to `maxLogEntries = 250000` and `maxExpectations = 15000`).
A suite that starts many short-lived servers can make them smaller with dev mode, `-Dmockserver.devMode=true` (or
`MOCKSERVER_DEV_MODE=true`), which fixes both stores at 1000 entries. The launcher passes the test JVM's `mockserver.*`
system properties to every server it starts, so dev mode applies to all of them, a `ClientAndServer` you start
yourself included. If 1000 is too small for a test (a full store overwrites its oldest entries, so a `verify` can stop
matching once more than 1000 requests or expectations accumulate in one server), raise the limits with
`-Dmockserver.maxLogEntries=…` and `-Dmockserver.maxExpectations=…` (or the `MOCKSERVER_*` variables, or a
`mockserver.properties` file); an explicit size always wins over dev mode's.

## Running via a JUnit 5 test extension

`MockServerExtension` starts the server, **for both mocking and proxying**, before any test runs, and stops it after
the tests have finished. `@MockServerSettings` sets its ports and other options. With the Java launcher on the class
path, it starts this server.

A `MockServerClient` or `ClientAndServer` is injected into any method through
[parameter resolution](https://junit.org/junit5/docs/current/user-guide/#extensions-parameter-resolution):
constructors, lifecycle methods (`@BeforeEach`, `@BeforeAll`) and test methods.

Add the extension's module, without its `mockserver-netty`, and the launcher:

```xml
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
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

> [!CAUTION]
> `@MockServerSettings` already includes `@ExtendWith(MockServerExtension.class)`. Do **not** put both on one test
> class: the server then starts twice, with port conflicts or other surprises. Use
> `@ExtendWith(MockServerExtension.class)` alone for the default settings, or `@MockServerSettings` alone to set ports
> or other options.

### Configure specific ports

```java
@ExtendWith(MockServerExtension.class)
@MockServerSettings(ports = {8787, 8888})
class ExampleTestClass {
    private final ClientAndServer client;

    public ExampleTestClass(ClientAndServer client) {
        this.client = client;
    }

    @Test
    void testSomething() {
        // ...
    }

}
```

### Inject MockServerClient into the constructor

```java
@ExtendWith(MockServerExtension.class)
class ExampleTestClass {
    private final ClientAndServer client;

    public ExampleTestClass(ClientAndServer client) {
        this.client = client;
    }

    @Test
    void testSomething() {
        // ...
    }

}
```

### Inject MockServerClient into @BeforeEach

```java
@ExtendWith(MockServerExtension.class)
class ExampleTestClass {
    private MockServerClient client;

    @BeforeEach
    public void beforeEachLifecycleMethod(MockServerClient client) {
        this.client = client;
    }

    @Test
    void testSomething() {
        // ...
    }

}
```

### Inject MockServerClient into a test method

```java
@ExtendWith(MockServerExtension.class)
class ExampleTestClass {

    @Test
    void testSomething(MockServerClient client) {
        // ...
    }

}
```

### Reset the server before each test (resetBeforeEach)

A shared server collects expectations across all the tests of a class. With `resetBeforeEach = true` in
`@MockServerSettings`, the server is reset (expectations, recorded requests and logs cleared) before each test method,
without a `client.reset()` of your own:

```java
@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class IsolatedTestClass {
    private final MockServerClient client;

    public IsolatedTestClass(MockServerClient client) {
        this.client = client;
    }

    @Test
    void firstTest() {
        // MockServer is clean — no expectations from any earlier test
        client.when(request().withPath("/hello"))
              .respond(response().withBody("world"));
        // ...
    }

    @Test
    void secondTest() {
        // MockServer is clean again — expectations from firstTest are gone
        client.when(request().withPath("/goodbye"))
              .respond(response().withBody("farewell"));
        // ...
    }
}
```

The reset runs in `BeforeEachCallback`, before any `@BeforeEach` method of the class. With `perTestSuite = true`, the
one shared server is reset before each test of every class in the suite.

The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
```

### The DNS port

MockServer's injected `ClientAndServer` gives the DNS mock's UDP port from `getDnsPort()`, with DNS mocking on
(`mockserver.dnsEnabled`), or from an extension registered with a server of your own:

```java
class ExampleDnsTestClass {
    @RegisterExtension
    static MockServerExtension mockServer = new MockServerExtension(
        ClientAndServer.startClientAndServer(configuration().dnsEnabled(true))
    );

    @Test
    void testSomething(ClientAndServer client) {
        int dnsPort = client.getDnsPort();
        // ...
    }
}
```

> [!WARNING]
> **Differs from MockServer.** With the launcher, `getDnsPort()` throws `UnsupportedOperationException`. Set
> `mockserver.dnsPort` to a port of your choosing with `mockserver.dnsEnabled=true`, and use that port.
> See [the divergences](../divergences.md) ("In-JVM entry points").

The same **dev mode** as for the [JUnit 4 rule](#running-via-a-junit-4-rule) makes the stores of every server the
extension starts smaller.

## Running via a Spring TestExecutionListener

`@MockServerTest` starts the server: the `mockserver-spring-test-listener` module registers a Spring
`TestExecutionListener` that starts a server on a free port for a test class with this annotation. The server is
reset after each test and stopped after all of them, through a shutdown hook. With the Java launcher on the class
path, it starts this server.

The server is shared by every test class, so `@MockServerTest` does not support tests run in parallel, unless each
test uses a unique value in each request matcher ([Running tests in parallel](running-tests-in-parallel.md)).

Add the listener's module, without its `mockserver-netty`, and the launcher:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-spring-test-listener</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

A `MockServerClient` is assigned to any field of the test of type `org.mockserver.client.MockServerClient`:

```java
@MockServerTest
@RunWith(SpringRunner.class)
public class ExampleSpringTestListenerTestWithClientInjection {

    private MockServerClient mockServerClient;

    @Test
    public void testSomething() {
        // test code
    }

}
```

To point a client (a Spring bean) at the server, give a test property the `${mockServerPort}` placeholder: it is
replaced by the server's free port.

```java
@RunWith(SpringRunner.class)
@MockServerTest("server.url=http://localhost:${mockServerPort}/path")
@ContextConfiguration(classes = MockServerTestFullSampleTest.Config.class)
public class ExampleSpringTestListenerTestWithUrlInjection {

    static class Client {
        @Value("${server.url}")
        private URI serverUrl;

        private final RestTemplate restTemplate = new RestTemplate();

        @Nullable
        public <T> T getResult(String path, Class<T> responseType) {
            return restTemplate.getForObject(serverUrl + path, responseType);
        }
    }

    static class Config {
        @Bean
        public Client client() {
            return new Client();
        }
    }

    @Autowired
    private Client client;

    private MockServerClient mockServerClient;

    @Test
    public void testSomething() {
        // test code
    }

}
```

Properties whose names start with `mockserver.` configure the server, so any [configuration property](configuration.md)
(`logLevel`, `maxExpectations` and the rest) can be set in the annotation. Every other property goes into Spring's
`Environment` as a test property, with `${mockServerPort}` replaced.

> [!NOTE]
> The server is shared by every test class, so the `mockserver.*` properties of the **first** `@MockServerTest` class
> to run are the ones used. When several classes set different ones, only the first class's take effect.

```java
@RunWith(SpringRunner.class)
@MockServerTest({
    "server.url=http://localhost:${mockServerPort}/path",
    "mockserver.initializationClass=org.mockserver.server.initialize.ExpectationInitializerExample",
    "mockserver.logLevel=WARN"
})
public class ExampleSpringTestListenerTestWithConfiguration {

    private MockServerClient mockServerClient;

    @Test
    public void testSomething() {
        // expectations from ExpectationInitializerExample are available immediately
    }

}
```

> [!WARNING]
> **Differs from MockServer.** `mockserver.initializationClass` names a Java class, which the binary cannot load: here
> it names an initializer that a [callback plugin](../callback-plugins.md) provides. Without one, the server warns
> that the setting has no effect. Use `mockserver.initializationJsonPath` for expectations in a JSON file. See
> [the divergences](../divergences.md) ("Startup with JVM-only input").

The free port is also a test property, and `@MockServerPort` injects it:

```java
@MockServerTest
@RunWith(SpringRunner.class)
public class ExampleSpringTestListenerTestWithPortInjection {

    @MockServerPort
    Integer mockServerPort;

    @Test
    public void testSomething() {
        // test code
    }

}
```

With DNS mocking on (`mockserver.dnsEnabled=true`), MockServer adds the DNS mock's UDP port the same way, as the
`${mockServerDnsPort}` placeholder and through `@MockServerDnsPort`; both are `-1` while DNS mocking is off:

```java
@MockServerTest({
    "mockserver.dnsEnabled=true",
    "resolver.address=127.0.0.1:${mockServerDnsPort}"
})
@RunWith(SpringRunner.class)
public class ExampleSpringTestListenerTestWithDnsPortInjection {

    @MockServerDnsPort
    Integer mockServerDnsPort;

    @Test
    public void testSomething() {
        // test code
    }

}
```

> [!WARNING]
> **Differs from MockServer.** The listener reads the DNS port from the in-JVM server, which the launcher does not
> have ([Client API](#client-api-starting-and-stopping)). Set `mockserver.dnsPort` with `mockserver.dnsEnabled=true`,
> and use that port in your properties. See [the divergences](../divergences.md) ("In-JVM entry points").

### Several named instances

When the code under test calls more than one service, start one server per service with `@MockServerInstance`, once
per service; each instance gets its own free port.

Each instance adds these properties to Spring's `Environment`:

- `mockserver.<name>.port`, the instance's port;
- `mockserver.<name>.baseUrl`, `http://localhost:<port>`;
- every name in `portProperties` (set to the port) and `baseUrlProperties` (set to the base URL), so that your
  application's own properties, such as `payment.url`, point at the mock. These override the values of
  `application.properties` and `@TestPropertySource`.

A `MockServerClient` (or `ClientAndServer`) field annotated `@InjectMockServer("<name>")` receives that instance's
client. `initializationJsonPath` loads expectations into one instance only: a JSON file, a class-path resource, a glob
such as `src/test/resources/payment/*.json`, or a directory of the file system (every `*.json` file directly in it; a
class-path directory is not expanded). `properties` takes the same `mockserver.*` settings as `@MockServerTest`, for
that instance only.

```java
@RunWith(SpringRunner.class)
@SpringBootTest
@MockServerInstance(
    name = "payment",
    baseUrlProperties = "payment.url",
    initializationJsonPath = "src/test/resources/payment"
)
@MockServerInstance(
    name = "inventory",
    portProperties = "inventory.port",
    properties = "mockserver.logLevel=WARN"
)
public class ExampleSpringTestListenerTestWithNamedInstances {

    @InjectMockServer("payment")
    private MockServerClient paymentMock;

    @InjectMockServer("inventory")
    private MockServerClient inventoryMock;

    @Value("${mockserver.inventory.baseUrl}")
    private String inventoryBaseUrl;

    @Test
    public void testSomething() {
        inventoryMock
            .when(request().withPath("/stock/42"))
            .respond(response().withBody("{\"available\": 3}"));

        // test code that calls ${payment.url} and ${inventory.port}

        paymentMock.verify(request().withPath("/payments"), once());
    }

}
```

Each instance is reset after every test method, and then restores the expectations it had when it started, so an
initialisation file applies to every test, not only the first; each time-to-live starts again from the reset. Changes
to an initialisation file during the run (with `mockserver.watchInitializationJson=true`) are not part of what is
restored.

An instance stops when the last Spring context that uses it closes. Spring caches test contexts, so this is usually
when the JVM exits, but an instance stops sooner when its context is marked `@DirtiesContext` or is evicted from
Spring's context cache. Test classes that declare an instance with the same name and settings share it and its Spring
context; do not call `stop()` on an injected instance, as a later test class that shares the context would then fail
with an error naming it.

**Parallel tests:** do not run test classes that share an instance in parallel in one JVM, since one class's reset
clears the other's expectations and recorded requests.

Instance names may contain letters, digits, `-` and `_`, and a name can be declared once in a test class and its
superclasses. `@MockServerInstance` can be used alone or with `@MockServerTest`; `MockServerClient` fields without the
annotation still receive the `@MockServerTest` server.

## Running from the command line

The server runs from the command line in these ways:

- [the binary](#using-the-binary): `mock-server run -p 1080`;
- [Docker](#docker-container): `docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1`.

### Using Homebrew

> [!WARNING]
> **Not in this server.** No Homebrew formula of this server is published: `brew install mockserver` installs Java
> MockServer, as its `mockserver` command. Use the binary below, or the image.

### Using the binary

Build the binary ([Installation](installation.md#build-the-binary)), or copy it out of the image
([Installation](installation.md#copy-the-binary-out-of-the-image)), then run it:

```sh
mock-server run -p <port>
```

It takes MockServer's command line, which upstream runs as `java -jar mockserver-netty-no-dependencies-9.2.0.jar`:
every command below is MockServer's, with `mock-server` in place of `java -jar <jar>`.

#### Subcommands

The command line has subcommands. The most common is `run`, which starts the server and serves expectations and
proxied traffic on the given port. The subcommand's name can be left out: bare options such as `-p 1080` are a `run`.

| Subcommand | What it does | Example |
| --- | --- | --- |
| `run` | start the server, mocking and proxying (the default subcommand) | `mock-server run -p 1080` |
| `ui` | start the server and open the dashboard in a browser | `mock-server ui -p 1080` |
| `proxy` | start the server as a forwarding proxy only: `run --proxy-to`, shorter | `mock-server proxy --to api.example.com:8080 -p 1080` |
| `openapi` | start the server with expectations made from an OpenAPI spec | `mock-server openapi ./petstore.yaml -p 1080` |
| `import` | load expectations from a JSON file into a server that is already running | `mock-server import ./expectations.json -p 1080` |
| `lint` | check expectation files for expectations that can never match, or will not match as written; needs no server | `mock-server lint ./expectations.json` |
| `demo` | start the server with a few example expectations, and print a getting-started URL and a sample `curl` | `mock-server demo -p 1080` |
| `version` | print the version and exit | `mock-server version` |
| `help` | print the usage of the command, or of a subcommand | `mock-server help run` |

`mock-server version` prints the MockServer release the server matches, `MockServer 9.2.0`.

#### Options for run

| Option | What it does | Configuration property |
| --- | --- | --- |
| `-p`, `--port <port>` | the port(s) to listen on; a comma-separated list binds several, e.g. `1080,1081`. HTTP, HTTPS and every proxy protocol share each port | `mockserver.serverPort` |
| `--proxy-to <target>` | forward unmatched requests to the target (port-forwarding mode): `host:port`, `https://host[:port]` (443 when no port) or `http://host[:port]` (80). A bare host name, with no port and no scheme, is refused | `mockserver.proxyRemoteHost` and `mockserver.proxyRemotePort` |
| `--openapi <specUrlOrPath>` | create expectations from an OpenAPI spec at start-up, a file or a URL | `mockserver.initializationOpenAPIPath` |
| `--init <fileOrGlob>` | create expectations from a JSON file or a glob at start-up | `mockserver.initializationJsonPath` |
| `--watch` | watch the `--init` or `--openapi` files and reload the expectations when they change, without a restart (polled about every 5 s); also `MOCKSERVER_WATCH_INITIALIZATION_JSON=true` | `mockserver.watchInitializationJson` |
| `--persist <file>` | persist expectations to the file; the server loads it again when it restarts | `mockserver.persistExpectations` and `mockserver.persistedExpectationsPath` |
| `-l`, `--log-level <level>` | the log level: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`, `OFF`, or Java's `FINEST`, `FINE`, `INFO`, `WARNING`, `SEVERE`, `OFF`; default `INFO` | `mockserver.logLevel` |
| `--dev` | defaults for a laptop or a test suite: `maxLogEntries=1000` and `maxExpectations=1000`, which use less memory; any explicit setting overrides them. Also `MOCKSERVER_DEV_MODE=true` | `mockserver.devMode` |
| `--validate-openapi <spec>` | validate every forwarded or proxied request, and its upstream response, against an OpenAPI spec (a URL, a file, or the JSON or YAML itself); violations are logged as `OPENAPI_REQUEST_VALIDATION_FAILED` and `OPENAPI_RESPONSE_VALIDATION_FAILED` events, and traffic is not blocked unless `--validate-enforce` is given | `mockserver.validateProxyOpenAPISpec` |
| `--validate-enforce` | with `--validate-openapi`: refuse a request that violates the spec with 400, and replace a non-conformant upstream response with 502 | `mockserver.validateProxyEnforce` |
| `--print-config` | print the effective configuration and exit (below) | none |
| `--proxy-setup` | set the server up as a TLS-intercepting proxy: generate a private CA instead of the public one, and print a copy-paste block for the client side | `mockserver.proxySetup` |
| `-extensions`, `--extensions <classes>` | MockServer's Java extension classes (see below) | `mockserver.extensions` |
| `-D<key>=<value>` | set a property, as a JVM `-D` does (repeatable) | any |
| `-h`, `--help` | print the usage and exit | none |

`--print-config` lists each known property as `name = value   [source]`, the source being the tier that supplied the
value (a system property, the properties file, an environment variable, or the default). A property changed from
its default shows the default it replaced. Sensitive values (passwords, keys, tokens, secrets, credentials) are
printed as `***REDACTED***`. After the properties, it lists every `mockserver.*` or `MOCKSERVER_*` key that is not a
known property, and so is ignored, with the property it was most likely meant to be (the key's name only, never its
value). The same report is answered as JSON at runtime by `GET /mockserver/config`; add `?nonDefault=true` to list only
the properties not at their default.

```bash
curl -s http://localhost:1080/mockserver/config?nonDefault=true
```

> [!WARNING]
> **Not in this server.** `--extensions` names Java extension classes, which this server cannot load: a named class
> refuses start-up, as MockServer refuses one that is not on its class path. See
> [the divergences](../divergences.md) ("Where extension classes come from").

#### Options for proxy

| Option | Required | What it does |
| --- | --- | --- |
| `--to <target>` | yes | forward every unmatched request to the target: `host:port`, or a URL such as `https://api.example.com` (443) or `http://api.example.com` (80); a bare host name, with no port and no scheme, is refused |
| `-p`, `--port <port>` | no | the port(s) to listen on |
| `-l`, `--log-level <level>` | no | the log level (above) |
| `--validate-openapi <spec>` | no | validate forwarded and proxied traffic against an OpenAPI spec (a URL, a file, or the spec itself); violations are logged, and `--validate-enforce` blocks them |
| `--validate-enforce` | no | with `--validate-openapi`, block non-conformant traffic (400 for requests, 502 for responses) |

#### Options for openapi

| Argument or option | Required | What it does |
| --- | --- | --- |
| `<specUrlOrPath>` | yes (positional) | the OpenAPI spec, a file or a URL |
| `-p`, `--port <port>` | no | the port(s) to listen on |
| `-l`, `--log-level <level>` | no | the log level (above) |

#### Options for import

`import` connects to a server that is **already running** and loads expectations into it from a JSON file; it starts
no server, so start one first (`mock-server run -p 1080`). The file holds one expectation or an array of them, the
format `--persist`, the dashboard's export and the active-expectations retrieve all write. Each expectation is
created, or updated when its `id` matches an existing one. A missing or invalid file, or a server it cannot reach,
prints an error and exits with a non-zero status.

| Argument or option | Required | What it does |
| --- | --- | --- |
| `<file>` | yes (positional) | a JSON file of one expectation or an array of them |
| `-p`, `--port <port>` | yes | the port of the running server |
| `-H`, `--host <host>` | no | the host of the running server; default `localhost` |

#### Options for lint

`lint` checks expectation files for mistakes that keep an expectation from matching: one that another always matches
first, a path without a leading `/`, `times` of 0, and the other rules of [Troubleshooting
matching](troubleshooting-matching.md). It starts and
contacts no server, and never changes the files. Several files are checked together, in the order given, so an
expectation in one file that hides one in another is found. Each finding names its file and its position in that
file, from 0:

```text
expectations.json [1] any method b
  WARNING PATH_MISSING_LEADING_SLASH: never matches: request paths always start with /, so use "/b"
checked 2 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

`lint` is advisory: it exits with 0 even when it finds warnings, unless you pass `--strict`. It exits with 1 when a
file cannot be read or holds an invalid expectation.

| Argument or option | Required | What it does |
| --- | --- | --- |
| `<file>...` | yes (positional) | one or more JSON files, each one expectation or an array of them |
| `--json` | no | print the report as JSON (the `PUT /mockserver/lint` format, with each finding's file) instead of text |
| `--strict` | no | also exit with 1 when a warning is found, for example to fail a CI step |

#### Options for demo

`demo` starts the server with a few example expectations (`GET /hello` and `GET /users/{id}`), and prints a
getting-started URL, the dashboard's URL and a sample `curl`: the fastest way to see the server answer without writing
an expectation first. It takes the same `-p`, `--port` (default 1080), `-l`, `--log-level` and `-D<key>=<value>`
options as `run`. Once it has started, try `curl http://localhost:1080/hello`.

#### Common examples

Start the server on port 1080:

```sh
mock-server run -p 1080
```

on two ports:

```sh
mock-server run -p 1080,1081
```

and forward unmatched requests to an upstream API:

```sh
mock-server run -p 1080 --proxy-to api.example.com:8080
```

Start the server with expectations from an OpenAPI spec, and persist those created through the API afterwards:

```sh
mock-server run -p 1080 \
    --openapi ./petstore.yaml \
    --persist ./expectations.json
```

Load expectations from a JSON file into a server already running on port 1080:

```sh
mock-server import ./expectations.json -p 1080
```

Check expectation files before loading them, failing on any warning:

```sh
mock-server lint --strict ./expectations.json ./more-expectations.json
```

Start a demo server with example expectations (then try `curl http://localhost:1080/hello`):

```sh
mock-server demo -p 1080
```

Start the server with expectations from a JSON file, and reload them whenever the file changes, without a restart:

```sh
mock-server run -p 1080 --init ./expectations.json --watch
```

Start the server as a forwarding proxy only (the short form, with a port):

```sh
mock-server proxy --to api.example.com:8080 -p 1080
```

with a URL, port 443 taken from `https://`:

```sh
mock-server proxy --to https://api.example.com -p 1080
```

and the same with `run --proxy-to`:

```sh
mock-server run -p 1080 --proxy-to https://api.example.com
```

> [!NOTE]
> A bare host name such as `--proxy-to api.example.com` (no port, no scheme) is refused. Use `api.example.com:8080`
> or a URL such as `https://api.example.com`.

#### Contract-validating proxy

`--validate-openapi` and `--validate-enforce` together make the server a contract-validating proxy that checks every
request and response against an OpenAPI spec: in CI to catch API drift early, or in a staging environment to find
clients that send non-conformant requests before they reach production.

**Step 1, report only.** Start without `--validate-enforce`. All traffic is forwarded unchanged, and violations are
logged as `OPENAPI_REQUEST_VALIDATION_FAILED` and `OPENAPI_RESPONSE_VALIDATION_FAILED` events. Nothing is blocked, so
existing clients are not affected:

```sh
mock-server proxy --to https://api.example.com -p 1080 \
    --validate-openapi ./openapi-spec.yaml
```

The violations appear in the log (and in the dashboard's log panel) as those events, with the path, the method, the
violation and its place in the schema.

**Step 2, enforce.** Add `--validate-enforce` to refuse non-conformant traffic: a request that violates the spec gets
a 400, and an upstream response that violates it is replaced with a 502:

```sh
mock-server proxy --to https://api.example.com -p 1080 \
    --validate-openapi ./openapi-spec.yaml \
    --validate-enforce
```

Notes:

- The spec can be a file, a URL, or the JSON or YAML itself, given as a string.
- Streamed responses (chunked transfer encoding, SSE) are validated in report-only mode even with
  `--validate-enforce`: their headers have gone to the client before the whole body is there.
- The flags are also the properties `mockserver.validateProxyOpenAPISpec` and `mockserver.validateProxyEnforce`, so an
  environment variable or a properties file sets them in Docker ([Configuration](configuration.md)).

Start the server with expectations from a JSON file:

```sh
mock-server run -p 1080 --init ./expectations.json
```

Everything that happens is logged: expectations set up, matched and cleared, and requests verified. The log helps most
when a test fails or an expectation does not match. `--log-level` sets the level, as in the table above.

The console is this server's own: its lines read
`<UTC timestamp>  INFO mock_server::server: port=1080 started on port: 1080`, `RUST_LOG` filters them by target, and
MockServer's logging configuration files are not read. The event log that `PUT /mockserver/retrieve?type=logs`
returns is MockServer's. See [Operations](operations.md#logging).

#### Legacy flags, still supported

Every flag of MockServer's earlier versions still works, so existing scripts and Docker commands need no change:

| Legacy flag | Its equivalent |
| --- | --- |
| `-serverPort <port>` | `run -p <port>` |
| `-proxyRemotePort <port>` | `run --proxy-to host:<port>` |
| `-proxyRemoteHost <hostname>` | `run --proxy-to <hostname>:port` |
| `-logLevel <level>` | `run -l <level>` |

For example, this legacy command works unchanged:

```sh
mock-server -serverPort 1080 -proxyRemotePort 80 -proxyRemoteHost www.mock-server.com -logLevel WARN
```

#### Configuration precedence

A setting is read from several sources. From highest to lowest:

1. **the command line**, e.g. `-p 1080`;
2. **a system property**, e.g. `-Dmockserver.serverPort=1080`;
3. **an environment variable**: the long form `MOCKSERVER_SERVER_PORT` before the short form `SERVER_PORT`;
4. **the properties file**, `mockserver.properties`.

So an option on the command line always overrides the same setting in an environment variable or the properties file.
[Configuration](configuration.md#how-a-value-is-read) gives every property's environment variable, and says how the
four settings the command line owns (`serverPort`, `proxyRemoteHost`, `proxyRemotePort`, `logLevel`) are resolved.

### Using the Maven plugin

> [!WARNING]
> **Not in this server.** `mvn org.mock-server:mockserver-maven-plugin:9.2.0:runForked` forks a JVM running Java
> MockServer ([Maven plugin](#maven-plugin)). Start the binary instead.

## Web archive (WAR)

> [!WARNING]
> **Not in this server.** `mockserver-war` deploys Java MockServer into a JEE web server, where the WAR's context path
> is left out of path matching and `new MockServerClient(host, port, contextPath)` reaches it. This server is not a
> WAR. Run the image or the binary next to the web server instead, and put it behind your own proxy if it must share a
> host name.

## NPM module and Grunt plugin

> [!WARNING]
> **Not in this server.** `mockserver-node` and its Grunt task start Java MockServer from Node.js code or a Grunt build
> (downloading its jar, or a JVM-less bundle of it). From Node.js, start the image or the binary as a child process,
> or with Testcontainers' Node module ([Testcontainers](testcontainers.md)), and use MockServer's Node client,
> `mockserver-client`, against it.

## Run via a client library (binary bundle)

> [!WARNING]
> **Not in this server.** The launchers of MockServer's Node, Python, Ruby, Go, .NET and Rust clients
> (`ensureBinary`, `start(port=1080)`, `MockServer::BinaryLauncher`, `mockserver.StartServer`,
> `MockServerBinaryLauncher.Start`, `launcher::start`) download MockServer's own bundle,
> `mockserver-<version>-<os>-<arch>.tar.gz`, a trimmed JVM with MockServer in it, from MockServer's GitHub releases
> (`MOCKSERVER_BINARY_BASE_URL`, `MOCKSERVER_BINARY_CACHE` and `MOCKSERVER_SKIP_BINARY_DOWNLOAD` steer them). This
> project publishes no such bundle, so the launchers start Java MockServer. Start this server as the image or the
> binary, and use the clients only as clients: they work unchanged against it.

## Docker container

The image runs the server in any environment with Docker; [Installation](installation.md#run-the-image) covers it in
full: pulling and verifying it, ports, environment variables, memory, the entry point, plugins, `/config`, health
checks and Docker Compose.

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

### One-command docker-compose recipes

MockServer's repository has docker-compose recipes, each a directory you can `docker compose up` with nothing else to
configure. They name MockServer's image; change `image:` to this one
(`quay.io/oxidestack/mock-server:9.2.0-rc.1`) to run them on this server:

```sh
cd examples/docker-compose/mock-from-openapi
docker compose up
```

| Recipe | What it does |
| --- | --- |
| [mock-from-openapi](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/mock-from-openapi) | serves mocks made from a mounted OpenAPI or Swagger spec |
| [record-replay-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/record-replay-proxy) | proxies to an upstream and records the traffic to a replayable expectations file |
| [validation-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/validation-proxy) | proxies to an upstream and validates requests and responses against an OpenAPI spec |
| [chaos-proxy](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/chaos-proxy) | proxies to an upstream while injecting latency and intermittent errors |

More combinations (other ports, mounted properties files, mTLS, persisted expectations) are in MockServer's
[docker-compose examples](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose).

## Helm chart

The chart runs the server in any Kubernetes cluster:

```sh
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

[Helm and Kubernetes](kubernetes.md) covers it in full: installing and verifying it, configuration, persistence, TLS,
clustering, and reaching the server.

## Testcontainers

To have a container of the server started and removed by your test run, use Testcontainers' MockServer modules with
this image ([Testcontainers](testcontainers.md)), rather than running a long-lived server yourself.

## Initialize and persist mocks

However you run the server, it can load expectations at start-up and keep them across restarts, through command-line
options, properties or environment variables:

| What you want | Command-line option | Environment variable |
| --- | --- | --- |
| load expectations from a JSON file or glob | `--init <fileOrGlob>` | `MOCKSERVER_INITIALIZATION_JSON_PATH` |
| load expectations from an OpenAPI spec | `--openapi <specUrlOrPath>` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` |
| persist expectations to a file across restarts | `--persist <file>` | `MOCKSERVER_PERSIST_EXPECTATIONS=true` and `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` |

For example, with Docker, mount a spec and serve it as a mock:

```sh
docker run -p 1080:1080 \
    -v "$(pwd)/openapi.yaml:/config/openapi.yaml" \
    -e MOCKSERVER_INITIALIZATION_OPENAPI_PATH=/config/openapi.yaml \
    quay.io/oxidestack/mock-server:9.2.0-rc.1
```

[Initializing expectations](initializing-expectations.md), [Persisting expectations](persisting-expectations.md) and
[Configuration](configuration.md) (each property with its environment variable) have the details.

## Bootstrap from a browser HAR

For a working mock made from real traffic: record the requests in your browser's developer tools (the Network tab),
**Export HAR**, and import the file into a running server. It creates one expectation per recorded entry:

```bash
curl -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @- <<'EOF'
{"log":{"version":"1.2","creator":{"name":"WebInspector","version":"537.36"},"entries":[{
  "request":{"method":"GET","url":"http://localhost:1080/api/books/1","headers":[],"queryString":[]},
  "response":{"status":200,"headers":[{"name":"Content-Type","value":"application/json"}],
    "content":{"mimeType":"application/json","text":"{\"id\":1,\"title\":\"Dune\"}"}}}]}}
EOF
```

With a file, `--data-binary @recording.har`. The server answers the recorded request from then on:

```bash
curl http://localhost:1080/api/books/1
```

The same endpoint imports Postman collections. [Importing expectations](importing-expectations.md) covers how the format
is detected, the options, and the other formats.

## Build and run from source

mock-server is written in Rust and built with cargo. You need a Rust toolchain and git:

```sh
git clone --recursive https://github.com/oxidestack/mock-server.git
cd mock-server
cargo build --release
```

This builds the executable `target/release/mock-server`. Run it as in
[Running from the command line](#running-from-the-command-line).
[Installation](installation.md#build-the-binary) says what the build needs for the embedded dashboard, and how to
build the container image (`make image`).

**Next:** once the server is running, [set up expectations](getting-started.md#tell-it-what-to-answer) to create your
first mock. Running it in a test suite? [Fast tests](fast-tests.md) gives the patterns that keep the cost per test down to
milliseconds.

---

*Derived from MockServer's documentation, [Running MockServer](https://www.mock-server.com/mock_server/running_mock_server.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
