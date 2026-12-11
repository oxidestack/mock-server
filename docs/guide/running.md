# Running the server

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/running.md) · [中文](../i18n/zh/guide/running.md) · [Español](../i18n/es/guide/running.md)
<!-- languages:end -->

mock-server is one executable that serves everything on one port, `1080` unless you choose another: the requests it
mocks or proxies, and the REST API under `/mockserver/` that tests use to control it. This page shows each way to
start it, from a container on your laptop to a server that a Java test starts for itself, and ends with the full
command line.

```mermaid
flowchart TD
    accTitle: Choosing how to run mock-server
    accDescr: Docker leads to the image, Testcontainers or Compose; a Java suite without Docker uses the Java launcher; otherwise the binary.
    Q1{Is Docker available where the tests run?}
    Q1 -->|yes| Q2{Who starts the server?}
    Q2 -->|the test itself| TC[Testcontainers]
    Q2 -->|you, or the CI job| D[docker run, Docker Compose]
    Q2 -->|a Kubernetes cluster| H[Helm chart]
    Q1 -->|no| Q3{Is it a Java test suite?}
    Q3 -->|yes| J[Java launcher over the binary]
    Q3 -->|no| B[The binary from a release]
```

The examples on this page start a server for an inventory service's tests: the code under test calls
`GET /inventory/42` and gets a small JSON document back.

## Start it with Docker

The image holds the executable and nothing else. Run it, publishing port `1080`:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

The server is ready when its status endpoint answers `200`, with its version and the ports it listens on:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

The image's own health check asks the same endpoint. Pulling, verifying the signature, mapping ports, memory limits
and the `/config` directory are on [Installation](installation.md#run-the-image).

## Start it without Docker

Every release attaches the executable for Linux (amd64, arm64) and macOS (Apple silicon, Intel) to its GitHub
release, signed, with its checksum and SBOM. [Installation](installation.md#download-the-binary) has the commands
that download and verify it. Unpacked, it starts with:

```sh
./mock-server run -p 1080
```

Two other ways give the same executable: build it from a clone of the repository with `cargo build --release`
([Installation](installation.md#build-the-binary)), or copy `/mock-server` out of the image, a static Linux build
that runs on any Linux host of its architecture
([Installation](installation.md#copy-the-binary-out-of-the-image)).

`run` is the default subcommand, so `./mock-server -p 1080` does the same, and so do the long-standing flags
`./mock-server -serverPort 1080` ([Legacy flags](#legacy-flags)). Every option is in
[Running from the command line](#running-from-the-command-line).

## Start it from your tests

A server that the test run starts and stops itself needs no environment prepared in advance. Two ways do it: a
container, through Testcontainers, wherever Docker runs; and, for Java suites, the Java launcher, which starts the
binary as a process behind the Java API that JUnit and Spring tests already use.

Either way, start one server for the whole suite and reset it between tests: a reset takes milliseconds, a new server
much longer ([Fast tests](fast-tests.md)).

### Testcontainers

Testcontainers modules exist for Java, JavaScript, Python, Go, .NET, Rust, Ruby and PHP. Each one starts this image
when you give it the image's name, waits until the server is ready, and removes the container when the tests end. In
Java:

```java
MockServerContainer mockServer = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
mockServer.start();
```

[Testcontainers](testcontainers.md) has the module, the dependency and an example for every language.

### The Java launcher

The Java test integrations (`ClientAndServer`, the JUnit 4 rule, the JUnit 5 extension, the Spring test listener and
the Spring Boot starter) start their server through the artifact `org.mock-server:mockserver-netty`. The **Java
launcher** is an artifact with the same classes that starts this server's binary as a separate process instead, so
those integrations, and your tests, run unchanged on top of it.

Build it from a clone of this repository; `make java-launcher` installs it into your local Maven repository as
`io.github.oxidestack:mockserver-netty:0.1.0` (it is not on Maven Central yet). Then, in your build, exclude
`mockserver-netty` from the integration you use and add the launcher in its place. For the JUnit 5 extension:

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

The other integrations are `mockserver-junit-rule`, `mockserver-spring-test-listener` and
`mockserver-spring-boot-starter`, with the same exclusion; code that calls `ClientAndServer` itself needs only the
launcher, in place of `mockserver-netty`. Use the plain artifacts: the shaded `*-no-dependencies` ones
(`mockserver-junit-jupiter-no-dependencies` and the others) carry a `ClientAndServer` of their own inside them, which
no exclusion can remove.

The launcher looks for the binary in this order, and fails to start a server with a message naming all three when
none is there:

1. the system property `mockServer.binary`, for example set in Surefire's `systemPropertyVariables`;
2. the environment variable `MOCK_SERVER_BINARY`;
3. `mock-server` on the `PATH`.

The server's console output goes to this JVM's standard output, or, appended, to the file the system property
`mockServer.log` names. Every `mockserver.*` system property of the test JVM reaches each server it starts as
configuration, read when that server starts. The server stops on `stop()`, or when the JVM exits; a JVM killed with
`SIGKILL` leaves it running.

What the process boundary changes:

- **Internals of an in-JVM server are not there.** `getDnsPort()`, `registerListener`, `setLogEventListener`,
  `getScheduler` and `getRequestsInFlight` throw `UnsupportedOperationException`. For DNS mocking, choose the port
  yourself with `mockserver.dnsPort` and use it.
- **A `Configuration` object becomes `-Dmockserver.*` properties.** A field with no property form, such as one that
  holds a Java object, throws when it is passed.
- **No Java classes are loaded into the server.** A class callback or an `initializationClass` names a
  [callback plugin](../callback-plugins.md) instead. Files are found as in the JVM: the launcher hands the server the
  test's class path, so a spec, a body file or an initializer under `src/test/resources` resolves.

[`docs/divergences.md`](../divergences.md) ("In-JVM entry points") lists each of these with its reason.

### Client API: starting and stopping

`ClientAndServer` starts a server and gives a client connected to it. Start it once for the test class and stop it
afterwards:

```java
import static org.mockserver.integration.ClientAndServer.startClientAndServer;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void startServer() {
        mockServer = startClientAndServer(1080);
    }

    @AfterAll
    static void stopServer() {
        mockServer.stop();
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // call the inventory client, pointed at http://localhost:1080
    }
}
```

`startClientAndServer()` with no port picks a free one, which `mockServer.getPort()` returns; with several ports
(`startClientAndServer(1080, 1081)`) the server listens on all of them. The later examples leave out the imports
shown here.

### Running via a JUnit 4 rule

`MockServerRule` starts a server on a free port before the first test of the class and stops it after the last. It
assigns a client to every field of type `MockServerClient`, and `mockServerRule.getClient()` returns the same client:

```java
public class InventoryClientTest {

    @Rule
    public MockServerRule mockServerRule = new MockServerRule(this);

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // the inventory client calls http://localhost:<mockServerRule.getPort()>
    }
}
```

Its dependency is `org.mock-server:mockserver-junit-rule:9.2.0`, with the exclusion above. The constructors:

| Constructor | Server |
| --- | --- |
| `MockServerRule(Object target)` | one per test class, on a free port |
| `MockServerRule(Object target, boolean perTestSuite)` | with `true`, one for every class of the JVM |
| `MockServerRule(Object target, Integer... ports)` | one per test class, on the given ports |
| `MockServerRule(Object target, boolean perTestSuite, Integer... ports)` | both |

`getPort()` gives the port the server listens on.

### Running via a JUnit 5 test extension

`MockServerExtension` starts a server before the first test of the class and stops it after the last. It injects a
`MockServerClient`, or a `ClientAndServer`, into any constructor, lifecycle method or test method that asks for one:

```java
@ExtendWith(MockServerExtension.class)
class InventoryClientTest {

    private final MockServerClient mockServer;

    InventoryClientTest(MockServerClient mockServer) {
        this.mockServer = mockServer;
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // ...
    }
}
```

A `@BeforeEach` method or a test method takes the client the same way, as a parameter:
`void readsTheStockLevel(MockServerClient mockServer)`.

`@MockServerSettings` sets the extension's options, and registers the extension itself: put it on the class alone,
never together with `@ExtendWith(MockServerExtension.class)`, which would start a second server on the same ports.

```java
@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {
    // ...
}
```

| Setting | Default | What it does |
| --- | --- | --- |
| `ports` | a free port | the ports the server listens on |
| `perTestSuite` | `false` | with `true`, one server for every class of the JVM |
| `resetBeforeEach` | `false` | with `true`, the server is reset (expectations, recorded requests and logs) before each test, before any `@BeforeEach` method runs; with `perTestSuite`, before each test of every class |

With DNS mocking on, `getDnsPort()` is not available through the launcher: set `mockserver.dnsEnabled=true` and a
`mockserver.dnsPort` of your choosing, and use that port.

### Running via a Spring TestExecutionListener

`@MockServerTest`, from `org.mock-server:mockserver-spring-test-listener:9.2.0`, starts one server on a free port for
the test classes that carry it, resets it after each test, and stops it when the JVM exits. It assigns a client to
every `MockServerClient` field, and makes the port available to your Spring configuration:

```java
@RunWith(SpringRunner.class)
@MockServerTest("inventory.url=http://localhost:${mockServerPort}")
@ContextConfiguration(classes = InventoryClientConfig.class)
public class InventoryClientTest {

    @Autowired
    private InventoryClient inventoryClient;   // reads ${inventory.url}

    @MockServerPort
    private Integer mockServerPort;

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // inventoryClient.stockOf("42") calls the server
    }
}
```

- **Properties.** Each string of `@MockServerTest` is a test property; `${mockServerPort}` in it becomes the server's
  port. A property named `mockserver.*` configures the server instead ([Configuration](configuration.md)), for
  example `"mockserver.logLevel=WARN"`. The server is shared, so the `mockserver.*` properties of the first class
  that starts it are the ones it keeps.
- **The port.** `@MockServerPort` injects it into a field.
- **DNS.** With `mockserver.dnsEnabled=true`, `${mockServerDnsPort}` and `@MockServerDnsPort` give the DNS port. They
  read it from an in-JVM server, which the launcher does not have: set `mockserver.dnsPort` and use that value.
- **Initializers.** `mockserver.initializationJsonPath` loads expectations from a JSON file. A
  `mockserver.initializationClass` names a callback plugin's initializer; without one, the server warns that the
  setting has no effect ([divergences](../divergences.md), "Startup with JVM-only input").
- **Parallel tests.** The one server serves every class, so classes run in parallel see each other's expectations,
  unless every request matcher carries a value unique to its test ([Running tests in
  parallel](running-tests-in-parallel.md)).

#### One server per service

When the code under test calls several services, `@MockServerInstance` starts one server for each, each on its own
free port, and `@InjectMockServer("<name>")` hands a test that instance's client:

```java
@RunWith(SpringRunner.class)
@SpringBootTest
@MockServerInstance(name = "inventory", baseUrlProperties = "inventory.url")
@MockServerInstance(
    name = "payments",
    portProperties = "payments.port",
    initializationJsonPath = "src/test/resources/payments"
)
public class CheckoutTest {

    @InjectMockServer("inventory")
    private MockServerClient inventory;

    @InjectMockServer("payments")
    private MockServerClient payments;

    @Test
    public void reservesStockThenCharges() {
        inventory
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // run the checkout, then:
        payments.verify(request().withPath("/payments"), VerificationTimes.once());
    }
}
```

| Attribute | What it does |
| --- | --- |
| `name` | the instance's name: letters, digits, `-` and `_`; once per test class and its superclasses |
| `portProperties` | properties set to the instance's port, overriding `application.properties` and `@TestPropertySource` |
| `baseUrlProperties` | properties set to its base URL, `http://localhost:<port>` |
| `initializationJsonPath` | expectations loaded into this instance only: a file, a class-path resource, a glob such as `src/test/resources/payments/*.json`, or a directory (each `*.json` directly in it) |
| `properties` | `mockserver.*` settings for this instance only |

Every instance also sets `mockserver.<name>.port` and `mockserver.<name>.baseUrl`. After each test an instance is
reset and loads its initial expectations again, so they hold for every test, with time-to-live counted from that
reset. An instance stops when the last Spring context using it closes: usually when the JVM exits, sooner for a
context marked `@DirtiesContext` or evicted from Spring's cache. Classes that declare the same name and settings share
the instance; do not `stop()` an injected one, and do not run classes sharing one in parallel in one JVM.

### Spring Boot versions

The Java client and its test integrations need Java 17 and the `jakarta` namespace, so they work with Spring Boot 3
and later (Spring Framework 6 and later). The Java launcher is built for Java 17 too.

| Spring Boot | Spring Framework | Namespace | The integrations |
| --- | --- | --- | --- |
| 3.x and later | 6 and later | `jakarta` | supported |
| 2.x | 5.x | `javax` | not a target: run the image or the binary, and use the client against it |

### Many servers in one test run

Every server keeps its expectations and its event log in bounded stores, whose default sizes follow the memory
available to it, up to 15000 expectations (`maxExpectations`) and 250000 log entries (`maxLogEntries`). A suite that starts many servers can keep them small with dev mode,
`-Dmockserver.devMode=true` on the test JVM, which the launcher passes to every server it starts: both stores hold
1000 entries. A full store drops its oldest entries, so a verification can stop finding a request once more than 1000
have arrived at one server; set `mockserver.maxLogEntries` or `mockserver.maxExpectations` yourself to raise either
limit, as an explicit size always wins over dev mode's.

## Run it with Docker Compose

As a Compose service, the server starts with the other services of a test environment. This one loads the inventory
service's expectations from a file mounted into `/config`:

```yaml
services:
  inventory:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/inventory.json
    volumes:
      - ./mocks:/config
```

Every setting is an environment variable, `MOCKSERVER_` and the property's name in upper snake case
([Configuration](configuration.md)). The same service, with other settings, covers the common set-ups:

| To | Set |
| --- | --- |
| serve mocks made from an OpenAPI specification | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH: /config/inventory-api.yaml` |
| proxy to a real service and record what passes through | `MOCKSERVER_PROXY_REMOTE_HOST`, `MOCKSERVER_PROXY_REMOTE_PORT`, and `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS: "true"` with `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` ([Record and replay](record-and-replay.md)) |
| proxy to a real service and check its traffic against a specification | `command: proxy --to inventory:8080 --validate-openapi /config/inventory-api.yaml` ([Contract-validating proxy](#contract-validating-proxy)) |
| proxy with added latency and errors | expectations that forward with a delay or fail a share of requests ([Chaos testing](chaos-testing.md)) |

The image's entry point is the executable, so a service's `command` is its command line. Port mappings, properties
files and more Compose examples are on [Installation](installation.md#docker-compose).

## Run it in Kubernetes

The Helm chart runs the server as a Deployment with a Service:

```sh
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

[Helm and Kubernetes](kubernetes.md) covers verifying the chart, its values, persistence, TLS, clustering and
reaching the server from your tests. A server shared by several teams or pipelines is the subject of
[Centralised deployment](centralised-deployment.md).

## Load expectations at start-up

However it runs, the server can start with expectations already in place, and keep the ones created later across a
restart:

| To | Command line | Environment variable |
| --- | --- | --- |
| load expectations from a JSON file or a glob | `--init <fileOrGlob>` | `MOCKSERVER_INITIALIZATION_JSON_PATH` |
| reload them when the files change | `--watch` | `MOCKSERVER_WATCH_INITIALIZATION_JSON=true` |
| create expectations from an OpenAPI specification | `--openapi <fileOrUrl>` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` |
| keep expectations in a file across restarts | `--persist <file> --init <file>` | `MOCKSERVER_PERSIST_EXPECTATIONS=true`, `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` and `MOCKSERVER_INITIALIZATION_JSON_PATH` naming the same file |

With the image, mount the files and name them:

```sh
docker run --rm -p 1080:1080 \
    -v "$(pwd)/mocks:/config" \
    -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
    quay.io/oxidestack/mock-server:9.2.1
```

A running server also takes expectations in bulk from other tools' files: a HAR file saved from a browser's network
tab, a Postman collection, WireMock mappings and more, through `PUT /mockserver/import`. Here a browser recorded one
call to the inventory service:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @- <<'EOF'
{"log": {"version": "1.2", "creator": {"name": "browser", "version": "1"}, "entries": [{
  "request": {"method": "GET", "url": "http://localhost:1080/inventory/42", "headers": [], "queryString": []},
  "response": {"status": 200, "headers": [{"name": "Content-Type", "value": "application/json"}],
    "content": {"mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}"}}}]}}
EOF
```

From then on the server answers that request as recorded:

```bash
curl -i http://localhost:1080/inventory/42
```

[Initializing expectations](initializing-expectations.md), [Persisting expectations](persisting-expectations.md) and
[Importing expectations](importing-expectations.md) have the details.

## Running from the command line

```text
mock-server [subcommand] [options]
```

### Subcommands

| Subcommand | What it does | Example |
| --- | --- | --- |
| `run` | starts the server for mocking and proxying; the default, so bare options are a `run` | `mock-server run -p 1080` |
| `ui` | starts the server and opens the [dashboard](dashboard.md) in a browser | `mock-server ui -p 1080` |
| `proxy` | starts the server as a forwarding proxy, a shorter `run --proxy-to` | `mock-server proxy --to inventory.example.com:8080 -p 1080` |
| `openapi` | starts the server with expectations made from an OpenAPI specification | `mock-server openapi ./inventory-api.yaml -p 1080` |
| `import` | loads expectations from a JSON file into a server that is already running | `mock-server import ./inventory.json -p 1080` |
| `lint` | checks expectation files for expectations that cannot match as written; needs no server | `mock-server lint ./inventory.json` |
| `demo` | starts the server with example expectations, and prints what to try | `mock-server demo -p 1080` |
| `version` | prints the version and exits | `mock-server version` |
| `help` | prints the usage of the command, or of one subcommand | `mock-server help run` |

### Options of run

| Option | What it does | Property |
| --- | --- | --- |
| `-p`, `--port <ports>` | the port, or a comma-separated list of ports (`1080,1081`); each serves HTTP, HTTPS and every proxy protocol | `serverPort` |
| `--proxy-to <target>` | forwards requests no expectation matches to `host:port`, `https://host[:port]` (443 by default) or `http://host[:port]` (80); a host with neither a port nor a scheme is refused | `proxyRemoteHost`, `proxyRemotePort` |
| `--init <fileOrGlob>` | creates expectations from a JSON file or a glob at start-up | `initializationJsonPath` |
| `--openapi <fileOrUrl>` | creates expectations from an OpenAPI specification at start-up | `initializationOpenAPIPath` |
| `--watch` | reloads the `--init` or `--openapi` files when they change, checking every 5 seconds (`watchInitializationJsonPollPeriodMillis`) | `watchInitializationJson` |
| `--persist <file>` | writes expectations to the file as they change; give the same file to `--init` to load it at the next start | `persistExpectations`, `persistedExpectationsPath` |
| `-l`, `--log-level <level>` | `TRACE`, `DEBUG`, `INFO` (the default), `WARN`, `ERROR` or `OFF`; `FINEST`, `FINE`, `WARNING` and `SEVERE` are accepted too | `logLevel` |
| `--dev` | dev mode: 1000 expectations and 1000 log entries at most, unless set explicitly ([Many servers in one test run](#many-servers-in-one-test-run)) | `devMode` |
| `--validate-openapi <spec>` | checks every forwarded or proxied request, and the response to it, against an OpenAPI specification: a file, a URL, or the document itself | `validateProxyOpenAPISpec` |
| `--validate-enforce` | with `--validate-openapi`, refuses a request that breaks the specification with `400`, and replaces a response that breaks it with `502` | `validateProxyEnforce` |
| `--proxy-setup` | sets the server up as a TLS-intercepting proxy with a certificate authority of its own, and prints the settings a client needs ([Configuring the system under test](configuring-sut.md)) | `proxySetup` |
| `--print-config` | prints the effective configuration and exits ([below](#see-the-effective-configuration)) | |
| `-D<key>=<value>` | sets any property, `-Dmockserver.logLevel=WARN`; repeatable | any |
| `--extensions <classes>` | names Java extension classes, which this server cannot load: start-up fails when one is named ([Extensions](extensions.md)) | `extensions` |
| `-h`, `--help` | prints the usage | |

Each property is `mockserver.<name>`, also set by its environment variable `MOCKSERVER_<NAME>`
([Configuration](configuration.md)).

### Options of the other subcommands

| Subcommand | Arguments and options |
| --- | --- |
| `proxy` | `--to <target>` (required, as `--proxy-to` above), `-p`, `-l`, `--validate-openapi`, `--validate-enforce` |
| `openapi` | `<fileOrUrl>` (required), `-p`, `-l` |
| `import` | `<file>` (required): one expectation or an array, as `--persist` and the dashboard's export write them; `-p <port>` (required) and `-H`, `--host <host>` (`localhost` by default) of the running server |
| `lint` | `<file>...` (one or more, checked together in the order given); `--json` for the report as JSON; `--strict` to exit with `1` on a warning |
| `demo` | `-p` (`1080` by default), `-l`, `-D<key>=<value>` |

`import` creates each expectation, or updates the one with the same `id`, and exits with a non-zero status when the
file is missing or invalid or the server cannot be reached.

`lint` starts no server and changes no file. It names each finding with its file and the expectation's position in
it, counted from 0:

```text
inventory.json [1] any method inventory/7
  WARNING PATH_MISSING_LEADING_SLASH: never matches: request paths always start with /, so use "/inventory/7"
checked 2 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

It exits with `0` when it finds only warnings, with `1` on a warning under `--strict`, and with `1` when a file
cannot be read or holds an invalid expectation. [Troubleshooting matching](troubleshooting-matching.md) explains
each rule.

`demo` answers `GET /hello` and `GET /users/{id}`, and prints the dashboard's address and `curl` commands to try.

### Examples

```sh
# the inventory mocks from a file, reloaded when it changes
mock-server run -p 1080 --init ./inventory.json --watch

# two ports
mock-server run -p 1080,1081

# mocks from a specification, and the expectations created later kept across restarts
mock-server run -p 1080 --openapi ./inventory-api.yaml --persist ./expectations.json

# requests no expectation matches go to the real service
mock-server run -p 1080 --proxy-to https://inventory.example.com

# check the files in CI, failing on any warning
mock-server lint --strict ./inventory.json ./orders.json
```

### Contract-validating proxy

With `--validate-openapi`, a proxy checks the traffic between a client and a real service against the service's
specification. Start without `--validate-enforce`: everything passes through unchanged, and each violation is
logged as an `OPENAPI_REQUEST_VALIDATION_FAILED` or `OPENAPI_RESPONSE_VALIDATION_FAILED` event, with the method, the
path, the violation and where in the schema it is. The events appear in the log and on the dashboard:

```sh
mock-server proxy --to https://inventory.example.com -p 1080 \
    --validate-openapi ./inventory-api.yaml
```

Once the log is clean, add `--validate-enforce` to stop violations: a request that breaks the specification gets
`400`, and a response that breaks it is replaced by `502`. A streamed response (chunked, or server-sent events) is
only reported, since its headers have reached the client before its body is complete.

### See the effective configuration

`--print-config` prints every property as `name = value   [source]`, the source being a system property (`-D`), the
properties file, an environment variable or the default; the options `-p` and `-l` are not part of the report. A
changed property shows the default it replaced, secrets print as `***REDACTED***`, and every `mockserver.*` or
`MOCKSERVER_*` key that is not a known property is listed, with the property it most likely means. A running server
gives the same report as JSON; with `nonDefault=true`, only the properties not at their default:

```bash
curl -s "http://localhost:1080/mockserver/config?nonDefault=true"
```

### Where a setting comes from

When one setting is given in several places, the first of these wins:

1. the command line (`-p 1080`);
2. a system property (`-Dmockserver.serverPort=1080`);
3. an environment variable, the long form `MOCKSERVER_SERVER_PORT` before the short form `SERVER_PORT`;
4. the properties file, `mockserver.properties`.

[Configuration](configuration.md#how-a-value-is-read) gives every property's names, and how the four that the command
line owns (`serverPort`, `proxyRemoteHost`, `proxyRemotePort`, `logLevel`) are resolved.

### Legacy flags

Four single-dash flags work as they always have, so existing scripts and container commands run unchanged:

| Flag | The same as |
| --- | --- |
| `-serverPort <ports>` | `run -p <ports>` |
| `-proxyRemoteHost <host>` | the host of `run --proxy-to` |
| `-proxyRemotePort <port>` | the port of `run --proxy-to` |
| `-logLevel <level>` | `run -l <level>` |

```sh
mock-server -serverPort 1080 -proxyRemoteHost inventory.example.com -proxyRemotePort 8080 -logLevel WARN
```

### The console

The server writes its own log lines to the console, each with a UTC timestamp, the level, the source and the port,
such as `INFO mock_server::server: port=1080 started on port: 1080`; `RUST_LOG` filters them by source. The event
log, which `PUT /mockserver/retrieve?type=LOGS` and the dashboard show, is a separate record of what each request
did ([Operations](operations.md#logging), [Debugging](debugging.md)).

## Launchers that do not start this server

Some packages that start a mock server for you start a Java one, not this server. Each has a replacement here:

### Homebrew and npx

`brew install mockserver` and `npx -p mockserver-node mockserver run` install and start a Java server. No Homebrew
formula or npm package of this server is published: download the binary
([Start it without Docker](#start-it-without-docker)) or run the image.

### Maven plugin

`mockserver-maven-plugin` starts a Java server inside Maven's JVM, or forks one, and a plugin's own dependencies cannot
be swapped for the Java launcher. For a server around the `integration-test` phase, use Testcontainers or the Java
launcher in the tests themselves, or have the build start the binary (`mock-server run -p 1080`). The plugin's
`initializationJson` is the server's `--init`; its `initializationClass`, a Java class, is replaced by expectations
the tests create, or a JSON initializer ([Initializing expectations](initializing-expectations.md)).

### NPM module and Grunt plugin

`mockserver-node` and its Grunt task download and start a Java server. From Node.js, start the image (with
Testcontainers' Node module, [Testcontainers](testcontainers.md)) or the binary as a child process, and use the Node
client, `mockserver-client`, against it.

### Web archive (WAR)

`mockserver-war` and `mockserver-proxy-war` deploy a Java server into a servlet container. This server is not a WAR:
run the image or the binary beside the servlet container, behind your own reverse proxy if the two must share a host
name.

### Run via a client library (binary bundle)

The Node, Python, Ruby, Go, .NET and Rust clients can download and start a bundled Java server (their
`ensureBinary`, `start`, `BinaryLauncher` and `launcher::start` helpers, steered by `MOCKSERVER_BINARY_BASE_URL`,
`MOCKSERVER_BINARY_CACHE` and `MOCKSERVER_SKIP_BINARY_DOWNLOAD`). No such bundle of this server exists: start the
image or the binary yourself, and use those libraries as clients only ([Clients](clients.md)).

### In-process, without an HTTP server

A Java server can also run inside the test JVM with no port at all, its requests passed as method calls (for an AWS
Lambda handler, say). This server is always a process with a port: use the Java launcher's `ClientAndServer` and send
requests over the loopback interface.
