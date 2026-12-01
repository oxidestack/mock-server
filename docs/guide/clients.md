# Clients

The clients that drive this server are MockServer's own, in nine languages, used unchanged: mock-server answers the
REST API they speak. This page shows how to install each one, how to create an expectation and verify a request with
it, and, at the end, the same set of operations in every language. Which clients and versions are tested against this
server is on [Client compatibility](client-compatibility.md#tested-against-this-server); the
[API reference](api.md) documents the REST API underneath.

The server can be controlled in these ways:

- the [REST API](#rest-api)
- [Java](#java)
- [Kotlin](#kotlin-dsl) (a DSL on top of the Java client)
- [JavaScript](#javascript) (both a browser API and a Node.js module)
- [Python](#python) (sync and async)
- [Ruby](#ruby)
- [Go](#go)
- [.NET](#net)
- [Rust](#rust)
- [PHP](#php)

With them you can:

- [create expectations](#create-expectation)
- [verify which requests have been received](#verify-requests)
- [clear](#clear-everything-that-matches-request-matcher) or [reset](#reset-everything) recorded requests, expectations
  or logs (selectively)
- retrieve:
  - [recorded requests](#retrieve-recorded-requests)
  - recorded requests and responses (*Debugging*)
  - active expectations (*Debugging*)
  - [recorded expectations](#retrieve-recorded-expectations)
  - [logs](#retrieve-recorded-log-messages)
- [bind](#bind-to-additional-free-port) additional ports for the server to listen on

> [!WARNING]
> **Not in this server.** The Node, Python, Ruby, Go, .NET and Rust clients can also start a local server, by
> downloading and launching MockServer's self-contained platform binary. That bundle is Java MockServer, and this
> project publishes none: start this server as the image or the binary
> ([Running the server](running.md#run-via-a-client-library-binary-bundle)) and use the clients only as clients.

## REST API

The REST API is documented in OpenAPI 3; the same specification is in this repository
(`spec/mockserver/mockserver-openapi.yaml`), and the server serves it at `GET /mockserver/openapi.yaml`. The
[API reference](api.md) lists its endpoints.

```bash
curl -s "http://localhost:1080/mockserver/openapi.yaml" | sed -n '1,3p'
```

## Java

MockServer's Java client comes in two forms:

- **`org.mockserver.client.MockServerClient`** — makes HTTP requests to a running server
- **`org.mockserver.integration.ClientAndServer`** — starts a local server and makes HTTP requests to it

`ClientAndServer` is part of `mockserver-netty`, which starts Java MockServer in your JVM. With the
[Java launcher](../java-launcher.md) in place of `mockserver-netty`, the same class starts this server as a process
behind the same API ([Running the server](running.md#client-api-starting-and-stopping) gives the dependencies).

Install via Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
</dependency>
```

Create an expectation:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

new MockServerClient("localhost", 1080)
    .when(
        request().withMethod("GET").withPath("/hello")
    )
    .respond(
        response().withStatusCode(200).withBody("world")
    );
```

The constructors above are fully supported. As a more discoverable alternative, a fluent `builder()` covers every
construction option (host, port, context path, TLS, control-plane JWT, proxy configuration and request override) with
defaults of `localhost` and `1080`:

```java
MockServerClient client = MockServerClient.builder()
    .host("localhost")
    .port(1080)
    .secure(true)
    .build();
```

Verify a request was received:

```java
import static org.mockserver.model.HttpRequest.request;
import org.mockserver.verify.VerificationTimes;

new MockServerClient("localhost", 1080)
    .verify(
        request().withPath("/some/path"),
        VerificationTimes.atLeast(1)
    );
```

### Importing documents and expectations

`importExpectations(json)` and `importExpectationsFromFile(path)` load one or more expectations (a single object or an
array — the same shape `retrieveActiveExpectations(...)` returns, `--persist` writes, or the dashboard exports) and
upsert them, creating or updating by `id`. `importDocument(json, format)` wraps `PUT /mockserver/import` to import a
HAR, a Postman collection or a Pact contract instead; `format` is one of `har`, `postman`, `pact`, or blank to detect
it from the JSON's shape:

```java
Expectation[] fromJson = mockServerClient.importExpectationsFromFile("fixtures/my-expectations.json");
Expectation[] fromPostman = mockServerClient.importDocument(postmanCollectionJson, "postman");
```

The REST endpoint also accepts `format=wiremock`, `mountebank` or `mockoon`, to migrate stubs, imposters and
environments from those tools, and `format=recording`, to re-import a persisted NDJSON archive of recorded
request/response pairs into the event log instead of creating expectations. **Call the REST endpoint directly for all
four of these, not `importDocument`.** The three migration formats answer `{"expectations": [...], "warnings": [...]}`
(so a foreign construct that could not be mapped faithfully is reported rather than dropped), and `importDocument`,
which expects a plain array of expectations, throws an `IllegalArgumentException` for them *after* the server has
applied the import. `recording` answers with recorded request/response pairs, which `importDocument` turns into
`Expectation` objects that were never registered, so its return value is wrong rather than an error:

```bash
curl -v -X PUT "http://localhost:1080/mockserver/import?format=wiremock" -d '{
  "mappings": [
    { "request": { "method": "GET", "url": "/stubbed" }, "response": { "status": 200, "body": "from WireMock" } }
  ]
}'
```

[Importing expectations](importing-expectations.md) covers every format.

### Operating mode and load scenarios

`retrieveMode()` reads the current operating mode (`GET /mockserver/mode`), the counterpart of `setMode(MockMode)`;
`deleteLoadScenario(name)` removes one registered load scenario, stopping it first if it runs
(`DELETE /mockserver/loadScenario/{name}`):

```java
MockMode currentMode = mockServerClient.retrieveMode();
mockServerClient.deleteLoadScenario("checkout-burst");
```

```bash
curl -v "http://localhost:1080/mockserver/mode"
```

### Replay and metrics

`replay(HttpRequest)` sends a captured request again to its upstream target (from its `Host` header or an explicit
`socketAddress`) and returns the live upstream response: unlike expectation matching, it re-runs one recorded call
against the real service. `scrapeMetrics()` wraps `GET /mockserver/metrics` and returns the response body as a
`String`: the Prometheus exposition text when `metricsEnabled` is `true`, or `null` when it is `false` (the server
answers `404` with no body), so check for `null` before using it. `retrieveMetrics()`, by contrast, returns the JSON
counter snapshot of `PUT /mockserver/retrieve?type=METRICS`:

```java
HttpResponse upstreamResponse = mockServerClient.replay(
    request().withMethod("GET").withPath("/orders/123").withHeader("Host", "api.example.com")
);
String prometheusText = mockServerClient.scrapeMetrics();
```

```bash status=404
curl -v "http://localhost:1080/mockserver/metrics"
```

The full body behind a truncated dashboard update
(`GET /mockserver/logEntryBody?id=<log entry id>&part=request|response`) has no Java client method; call the endpoint
directly if your tool needs an untruncated body by log entry id.

### Control-plane authorisation and lifecycle

`withControlPlaneJWT(String)` (or its `Supplier<String>` overload, called again for every request, for a short-lived
token that is refreshed) attaches a JWT to every control-plane request when control-plane authorisation is on
(*Control plane authorisation*):

```java
MockServerClient client = new MockServerClient("localhost", 1080)
    .withControlPlaneJWT(() -> tokenCache.currentToken());
```

When the server accepts control-plane basic authentication, `withControlPlaneBasicAuthentication(username, password)`
sends a username and password instead, on every control-plane request and on the callback and breakpoint WebSockets.
The server accepts them only over HTTPS, so also call `withSecure(true)`. The other clients have the same option: Node
`basicAuthUsername` / `basicAuthPassword` in `options`, Python and Ruby `control_plane_basic_auth`, Go
`WithControlPlaneBasicAuthentication`, .NET `WithControlPlaneBasicAuthentication`, Rust
`control_plane_basic_authentication` and PHP `withControlPlaneBasicAuthentication`. If a bearer token is set as well,
the token is sent.

```java
MockServerClient client = new MockServerClient("localhost", 1080)
    .withSecure(true)
    .withControlPlaneBasicAuthentication("admin", System.getenv("MOCKSERVER_PASSWORD"));
```

Lifecycle and connection state: `hasStarted()` and `hasStopped()` poll (with overloads for attempts and timeout) until
the server answers or stops answering; `isRunning()` also polls (10 attempts, 500 ms apart, by default, as its
`isRunning(attempts, timeout, timeUnit)` overload does with those arguments) but is `@Deprecated` in favour of
`hasStarted()` and `hasStopped()`; `stopAsync()` stops the server without blocking and returns a
`Future<MockServerClient>`; `isSecure()` says whether the client talks TLS; `remoteAddress()` returns the
`InetSocketAddress` it connects to.

### Retrieving by expectation id

Every `retrieve...` family has a `*ById(expectationId)` variant that limits the result to one expectation:
`retrieveActiveExpectationsById`, `retrieveRecordedExpectationsById`, `retrieveRecordedRequestsById` and
`retrieveRecordedRequestsAndResponsesById` each also have a `Format` overload for the serialised string;
`retrieveLogMessagesById` (the joined log text, a `String`) and `retrieveLogMessagesArrayById` (the same text split into
a `String[]`) take no `Format`, as logs have only the one text form. Each sends `PUT /mockserver/retrieve` with the id
as its body:

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"id": "hello-world", "httpRequest": {"path": "/hello"}, "httpResponse": {"body": "world"}}'
curl -s "http://localhost:1080/hello"
-->

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS&format=JSON" -d '{
    "id": "hello-world"
}'
```

### Maven Central

MockServer publishes its Java artifacts to Maven Central under the `org.mock-server` group id. Each comes in two forms:

- **The `-no-dependencies` form**, which MockServer recommends: the same code with its transitive dependencies bundled
  into the jar and relocated under `shaded_package.*`. Its POM declares **no transitive dependencies**, so it cannot
  clash with the versions of Netty, Jackson, Guava, Bouncy Castle, GraphQL Java and so on that your project uses, and
  CVE scanners do not flag unused transitive dependencies. A few packages are bundled **without** relocation, because
  they only work under their own names or are an API you share with MockServer: the SLF4J API, Velocity, Rhino,
  snappy-java and lz4-java. The JUnit and Spring integrations do not bundle the framework they plug into:
  `mockserver-junit-rule-no-dependencies` and `mockserver-integration-testing-no-dependencies` use your JUnit 4,
  `mockserver-junit-jupiter-no-dependencies` your JUnit Jupiter, and `mockserver-spring-test-listener-no-dependencies`
  your Spring (`spring-test` and `spring-context`). Their POMs list that framework as a `provided` dependency, which
  Maven and Gradle do not pass on.
- **The plain form**: the unshaded jar, its transitive dependencies declared in the POM.

> [!WARNING]
> **Differs from MockServer.** To start this server in the test JVM, use the plain form. The `-no-dependencies` forms
> of the artifacts that start a server (`mockserver-netty-no-dependencies`, `mockserver-junit-rule-no-dependencies`,
> `mockserver-junit-jupiter-no-dependencies`, `mockserver-spring-test-listener-no-dependencies`) bundle MockServer's
> own `ClientAndServer`, which no exclusion removes; the plain forms, with `mockserver-netty` excluded and the
> [Java launcher](../java-launcher.md) added, start this server. A client that only talks to a running server
> (`mockserver-client-java-no-dependencies`) works in either form. See [the divergences](../divergences.md)
> ("In-JVM entry points").

**Moving from 5.15.x or earlier:** the `<classifier>shaded</classifier>` form was removed in MockServer 6.0.0. Replace
it with the matching `-no-dependencies` artifact (`mockserver-client-java` with `<classifier>shaded</classifier>`
becomes `mockserver-client-java-no-dependencies`).

#### Artifact summary

| Use case | Artifact | With this server |
| --- | --- | --- |
| Talk to a running server from Java code | `mockserver-client-java` or `mockserver-client-java-no-dependencies` | as is |
| Start a server in your tests or application | `mockserver-netty` | replaced by the Java launcher |
| A JUnit 4 `@Rule` that starts a server per test | `mockserver-junit-rule` | with the Java launcher |
| A JUnit 5 extension that starts a server per test | `mockserver-junit-jupiter` | with the Java launcher |
| Spring `TestExecutionListener` integration | `mockserver-spring-test-listener` | with the Java launcher |
| Shared integration-test helpers | `mockserver-integration-testing` | as is |
| Start and stop a server from a Maven build | `mockserver-maven-plugin` | not in this server |
| Deploy to a servlet container (mock or proxy mode) | `mockserver-war`, `mockserver-proxy-war` | not in this server |
| Run from a single executable jar | `mockserver-netty:jar-with-dependencies` | the binary instead |
| Align all MockServer module versions | `mockserver-bom` (import) | as is |

#### mockserver-bom: bill of materials

Import `mockserver-bom` to keep the MockServer modules you use on one consistent version, and declare each without
repeating it. The BOM manages **only** MockServer's own `org.mock-server` modules; it does **not** pin the third-party
libraries they use (Jackson, Netty, Guava, Nimbus and so on), so importing it never changes the versions or scopes
your project resolves for them. With the `-no-dependencies` forms there are no transitive dependencies to align, so the
BOM is rarely needed.

**Strict version alignment.** If your build enforces one version of every dependency, for example with the Maven
Enforcer [`dependencyConvergence`](https://maven.apache.org/enforcer/enforcer-rules/dependencyConvergence.html) rule,
importing `mockserver-bom` does *not* converge MockServer's third-party transitive versions for you (earlier releases
pinned them, which silently overrode consumers' own versions and scopes, so it was removed). Manage those versions
yourself, or import each project's own BOM.

Maven: import the BOM in `dependencyManagement`, then declare MockServer artifacts without a version:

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

Gradle: use the platform dependency:

```kotlin
testImplementation(platform("org.mock-server:mockserver-bom:9.2.0"))
```

#### mockserver-netty: embedded server

MockServer's Netty-based HTTP(S) server for mocking and proxying, for a MockServer running inside your test JVM or
application. Its variants are `mockserver-netty-no-dependencies` (shaded), `mockserver-netty` (unshaded),
`mockserver-netty:9.2.0:jar-with-dependencies` (one executable jar, for `java -jar`) and
`:jar-with-dependencies-linux-x86_64` / `:jar-with-dependencies-linux-aarch_64` (Linux only, each with that one
architecture's native libraries).

> [!WARNING]
> **Not in this server.** Every variant of `mockserver-netty` is Java MockServer. For a server in the test JVM's
> control, the [Java launcher](../java-launcher.md) takes `mockserver-netty`'s place: the same coordinates' API,
> `ClientAndServer` and `MockServer`, starting this server's binary as a process
> ([Running the server](running.md#client-api-starting-and-stopping)). For `java -jar`, run the binary
> ([Installation](installation.md#build-the-binary)).

#### mockserver-client-java: Java client

The Java client that talks to a running server, whether one a `ClientAndServer` started or a remote one:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java-no-dependencies</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Its variants are `org.mock-server:mockserver-client-java-no-dependencies:9.2.0` (shaded, no transitive dependencies)
and `org.mock-server:mockserver-client-java:9.2.0` (unshaded).

#### mockserver-junit-rule: JUnit 4 integration

A JUnit 4 `@Rule` that starts a server on a free port before each test and stops it after
([Running the server](running.md#running-via-a-junit-4-rule), which gives the dependencies with the launcher):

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
```

Its variants are `org.mock-server:mockserver-junit-rule-no-dependencies:9.2.0`, which starts Java MockServer, and
`org.mock-server:mockserver-junit-rule:9.2.0`.

#### mockserver-junit-jupiter: JUnit 5 integration

A JUnit 5 extension that starts a server for tests annotated with `@MockServerSettings` and
`@ExtendWith(MockServerExtension.class)` ([Running the server](running.md#running-via-a-junit-5-test-extension)):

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
```

Its variants are `org.mock-server:mockserver-junit-jupiter-no-dependencies:9.2.0`, which starts Java MockServer, and
`org.mock-server:mockserver-junit-jupiter:9.2.0`.

#### mockserver-spring-test-listener: Spring integration

A Spring `TestExecutionListener` that starts a server for tests in Spring projects
([Running the server](running.md#running-via-a-spring-testexecutionlistener)):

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
```

Its variants are `org.mock-server:mockserver-spring-test-listener-no-dependencies:9.2.0`, which starts Java
MockServer, and `org.mock-server:mockserver-spring-test-listener:9.2.0`.

#### mockserver-integration-testing: shared test helpers

A library of integration-test helpers (assertion utilities, fixtures, shared base classes) that MockServer's own tests
use, and that other test suites can reuse:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-integration-testing-no-dependencies</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Its variants are `org.mock-server:mockserver-integration-testing-no-dependencies:9.2.0` and
`org.mock-server:mockserver-integration-testing:9.2.0`.

#### mockserver-maven-plugin: Maven plugin

> [!WARNING]
> **Not in this server.** MockServer's Maven plugin starts, stops and forks Java MockServer as part of a build, bound
> to the `pre-integration-test` and `post-integration-test` phases. [Running the server](running.md#maven-plugin) says
> what starts this server around those phases instead.

#### mockserver-war and mockserver-proxy-war: servlet WARs

> [!WARNING]
> **Not in this server.** MockServer's WARs host Java MockServer, in mock or proxy mode, in a servlet container. This
> server is not a WAR ([Running the server](running.md#web-archive-war)).

#### Snapshots

MockServer publishes pre-release `-SNAPSHOT` builds of these artifacts to the Sonatype Central Portal snapshot
repository, <https://central.sonatype.com/repository/maven-snapshots/org/mock-server/>. No snapshot is tested against
this server ([Client compatibility](client-compatibility.md#tested-against-this-server)).

With Maven, add the snapshot repository to your `~/.m2/settings.xml` (preferred) or to the project's `pom.xml`:

```xml
<profile>
    <id>sonatype</id>
    <activation>
        <activeByDefault>true</activeByDefault>
    </activation>
    <repositories>
        <repository>
            <id>central-portal-snapshots</id>
            <name>Sonatype Central Portal snapshots</name>
            <url>https://central.sonatype.com/repository/maven-snapshots/</url>
            <releases>
                <enabled>false</enabled>
            </releases>
            <snapshots>
                <enabled>true</enabled>
            </snapshots>
        </repository>
    </repositories>
</profile>
```

then name the snapshot version in the dependency. With Gradle:

```kotlin
repositories {
    maven { url = uri("https://central.sonatype.com/repository/maven-snapshots/") }
}
```

## Kotlin DSL

**`mockserver-client-kotlin`** adds Kotlin builders and extension functions to the Java client, so expectations and
verifications read as Kotlin rather than as chains of Java builder calls. It works with both `MockServerClient` and
`ClientAndServer`, and everything the Java client offers is still there on the same object.

Install via Maven (it brings in `mockserver-client-java` and the Kotlin standard library):

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-kotlin</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

or Gradle:

```kotlin
testImplementation("org.mock-server:mockserver-client-kotlin:9.2.0")
```

To start a server from a test, add the [Java launcher](../java-launcher.md) as well, where MockServer adds
`mockserver-netty`.

Create an expectation, with the request and its response on one line:

```kotlin
import org.mockserver.client.MockServerClient
import org.mockserver.client.kotlin.expect

val mockServer = MockServerClient("localhost", 1080)

mockServer.expect { request { method = "GET"; path = "/hello" } respond { status = 200; body = "world" } }
```

or as a block, with headers, query parameters, a JSON body, a delay, a match count and a time to live:

```kotlin
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import org.mockserver.matchers.Times

mockServer.expect {
    id = "create-order"          // a later expectation with the same id replaces this one
    times = Times.exactly(2)
    timeToLive = 5.minutes
    request {
        method = "POST"
        path = "/orders"
        header("X-Tenant", "acme")
        queryParameter("dryRun", "false")
        json("""{ "sku": "abc" }""")    // other fields in the request body are ignored
    }
    respond {
        status = 201
        header("Location", "/orders/1")
        json("""{ "id": 1 }""")
        delay = 250.milliseconds
    }
}
```

Instead of `respond`, an expectation can `forward` the request or produce an `error`:

```kotlin
mockServer.expect { request { path = "/legacy/.*" } forward { host = "legacy.example.com"; port = 8080 } }
mockServer.expect { request { path = "/flaky" } error { dropConnection = true } }
```

Verify requests, at least once by default, or in order:

```kotlin
import org.mockserver.client.kotlin.verify
import org.mockserver.client.kotlin.verifySequence
import org.mockserver.verify.VerificationTimes

mockServer.verify { method = "GET"; path = "/hello" }
mockServer.verify(VerificationTimes.exactly(2)) { path = "/orders" }
mockServer.verify(VerificationTimes.never()) { path = "/admin" }

mockServer.verifySequence {
    request { path = "/login" }
    request { path = "/orders" }
}
```

Clear and retrieve take the same request block: `mockServer.clear { path = "/orders" }`,
`mockServer.retrieveRecordedRequests { method = "POST" }` and
`mockServer.retrieveActiveExpectations { path = "/orders" }`.

Anything the DSL does not cover is one call away. `body(...)` accepts any Java body matcher, such as `regex(...)` or
`jsonPath(...)`; `customize { }` gives you the underlying Java `HttpRequest` or `HttpResponse`; and the standalone
`request { }`, `response { }` and `expectation { }` builders produce Java objects for any `MockServerClient` method:

```kotlin
import org.mockserver.client.kotlin.request
import org.mockserver.client.kotlin.response

mockServer.`when`(request { path = "/teapot" }).respond(response { status = 418 })
```

An expectation needs exactly one `request { }` and exactly one action; the DSL throws `IllegalStateException` before
it contacts the server if either is missing or repeated. The client's calls block, as the Java client's do; from a
coroutine, call them inside `withContext(Dispatchers.IO)`.

## Spring Boot starter

For Spring Boot applications, **`mockserver-spring-boot-starter`** configures a local server and exposes an injectable
`MockServerClient` bean. It is meant for **local development and integration testing** (it starts a real server) and
is **disabled by default**, so adding it to the class path never changes an application's behaviour on its own. With
the [Java launcher](../java-launcher.md) in place of `mockserver-netty`, the server it starts is this one:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-spring-boot-starter</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
```

Turn it on, and optionally choose a port, in `application.properties`; use a development or test profile so that it
never runs in production:

```properties
mockserver.enabled=true
mockserver.port=1080
# optional:
# mockserver.initialization-json=classpath:initializerJson.json
# mockserver.log-level=WARN
```

| Property | Default | Description |
| --- | --- | --- |
| `mockserver.enabled` | `false` | The switch: start the server and register the bean |
| `mockserver.port` | `0` | The port to bind; `0` picks a free port (read it from the bean with `getPort()`) |
| `mockserver.initialization-json` | | The path of an initialisation JSON file of expectations to load |
| `mockserver.log-level` | | The server's log level (`WARN`, `INFO`, `DEBUG`, `OFF`) |

Then inject the client anywhere in your application context:

```java
import org.mockserver.client.MockServerClient;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

@Service
class MyClient {
    MyClient(MockServerClient mockServerClient) {
        mockServerClient
            .when(request().withMethod("GET").withPath("/hello"))
            .respond(response().withStatusCode(200).withBody("world"));
    }
}
```

The server starts when the Spring context refreshes and stops when it closes. One bean is registered, injectable as
either `MockServerClient` or `ClientAndServer`; declare your own bean to replace it.

## JavaScript

MockServer's JavaScript client comes in two forms:

- a browser API file,
  [`mockServerClient.js`](https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js)
- a Node.js npm module, [`mockserver-client`](https://www.npmjs.com/package/mockserver-client)

Include the browser client in an HTML page:

```html
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
```

Or install the Node.js module from npm:

```sh
npm install mockserver-client --save-dev
```

Create an expectation:

```javascript
const mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080).mockAnyResponse({
    httpRequest: { method: "GET", path: "/hello" },
    httpResponse: { statusCode: 200, body: "world" }
});
```

Verify a request was received:

```javascript
const mockServerClient = require('mockserver-client').mockServerClient;

mockServerClient("localhost", 1080)
    .verify({ path: "/some/path" }, 1)
    .then(
        function () { /* request was received at least once */ },
        function () { /* verification failed */ }
    );
```

For jest, vitest, mocha or `node:test`, the client also ships a `setupMockServer()` helper, not tied to one framework,
that starts and stops a server and hands back a ready client and an idempotent `stop()`:

```javascript
const { setupMockServer } = require('mockserver-client/setupMockServer');

let mockServer;
beforeAll(async () => { mockServer = await setupMockServer({ serverPort: 1080 }); });
afterAll(async () => { await mockServer.stop(); });

test('responds', async () => {
    await mockServer.client.mockAnyResponse({
        httpRequest: { path: "/hello" },
        httpResponse: { body: "world" }
    });
});
```

> [!WARNING]
> **Not in this server.** `setupMockServer()` starts the server through
> [`mockserver-node`](https://www.npmjs.com/package/mockserver-node), which runs Java MockServer. Start this server
> before the tests instead (the image, the binary, or Testcontainers' Node module, [Testcontainers](testcontainers.md))
> and use `mockServerClient("localhost", 1080)` against it, with `reset()` between tests
> ([Client compatibility](client-compatibility.md#node)).

### Closing callback WebSockets

`client.close()` closes the callback WebSockets opened for `mockWithCallback`, the callback and forward-callback
actions, and breakpoints, so that they stop keeping the process alive. They are kept in a registry of the module, keyed
by `host:port[contextPath]`, not per client: calling `close()` on *any* `mockServerClient(...)` pointed at the same
host, port and context path closes the WebSockets shared by *every* such client in the process. It sends nothing to the
server: the expectations and breakpoints that use those WebSockets stop working until a later callback or breakpoint
opens a new one. `client.reset()` closes them too, and also clears the server's state:

```javascript
const mockServerClient = require('mockserver-client').mockServerClient;

const client = mockServerClient("localhost", 1080);
// ... use client for callbacks/breakpoints ...
await client.close(); // stop the callback WebSocket(s) keeping the process alive
```

### Callback WebSocket timeout

The optional `options` argument of `mockServerClient(host, port, contextPath, tls, caCertPemFilePath, options)` takes
`callbackWebSocketTimeoutMillis`: how long a callback or breakpoint waits for its WebSocket to receive its client id
before it gives up (default `10000`). Also in `options`: `bearerToken` / `bearerTokenSupplier` or `basicAuthUsername` /
`basicAuthPassword` for control-plane authentication, and `clientCertPemFilePath` / `clientKeyPemFilePath` for mutual
TLS.

```javascript
const mockServerClient = require('mockserver-client').mockServerClient;

const client = mockServerClient("localhost", 1080, undefined, false, undefined, {
    callbackWebSocketTimeoutMillis: 30000
});
```

### Package exports and module imports

Since 9.0.0 the package's `package.json` resolves every importable path through an explicit
[`exports` map](https://nodejs.org/api/packages.html#exports) rather than a bare `main` field: a `require` or `import`
of anything not listed there (an undocumented deep path into the package) fails to resolve, where it may have worked
by accident before. The supported subpaths are `mockserver-client` (or `mockserver-client/index`),
`mockserver-client/mockServerClient` (the module itself, bypassing the top-level `index.js`),
`mockserver-client/llm`, `mockserver-client/mcpMockBuilder`, `mockserver-client/a2aMockBuilder`,
`mockserver-client/setupMockServer`, `mockserver-client/sendRequest`, `mockserver-client/webSocketClient`, and the
types-only `mockserver-client/mockServer` and `mockserver-client/llmTypes`.

**Named ES-module imports work**; before 9.0.0 only the default import did:

```javascript
// now works (previously only the default import did):
import { mockServerClient, MockMode, setupMockServer, llm, mcpMock, a2aMock } from 'mockserver-client';
```

TypeScript typings are published for this client and for the companion
[`mockserver-node`](https://www.npmjs.com/package/mockserver-node) launcher, and **both need `@types/node`** in a
TypeScript project that uses them: `mockserver-client`'s `mockServerClient.d.ts` refers to the ambient `Buffer` type
(in `storeBinaryFile`'s and `uploadGrpcDescriptor`'s parameter types) without importing it, and `mockserver-node`'s
typings use Node's built-in types for the process APIs it wraps. If your `tsconfig.json` sets an explicit `"types"`
array, `"node"` must be in it. `import mockserver = require(...)` and `import * as mockserver from ...` work with or
without `esModuleInterop`; a default import needs `esModuleInterop` and is otherwise a compile error.

### npm

npm holds two MockServer modules:

- [`mockserver-client`](https://www.npmjs.com/package/mockserver-client): the Node.js client, above, used unchanged
  against this server;
- [`mockserver-node`](https://www.npmjs.com/package/mockserver-node): a Node.js module and Grunt tasks that start and
  stop a server.

> [!WARNING]
> **Not in this server.** `mockserver-node`'s `start_mockserver` and `stop_mockserver`, and its Grunt tasks, run Java
> MockServer with the `java` command (or download MockServer's JVM bundle). [Running the
> server](running.md#npm-module-and-grunt-plugin) says what to start from Node.js instead.

## Python

MockServer's Python client has a synchronous and an asynchronous API:

- **`MockServerClient`** — a synchronous client, wrapping the async implementation
- **`AsyncMockServerClient`** — a native async client, using `asyncio`

It is the [`mockserver-client`](https://pypi.org/project/mockserver-client/) package on PyPI, with WebSocket response
callbacks as well. Install it with pip:

```sh
pip install mockserver-client
```

The synchronous client works as a context manager:

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

with MockServerClient("localhost", 1080) as client:
    client.when(
        HttpRequest(path="/hello")
    ).respond(
        HttpResponse(status_code=200, body="world")
    )
```

The async client with `async with`:

```python
from mockserver import AsyncMockServerClient, HttpRequest, HttpResponse

async with AsyncMockServerClient("localhost", 1080) as client:
    await client.when(
        HttpRequest(path="/hello")
    ).respond(
        HttpResponse(status_code=200, body="world")
    )
```

A failed verification raises `MockServerVerificationError` (a subclass of both `MockServerError` and
`AssertionError`); a failed connection raises `MockServerConnectionError`:

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes
from mockserver.exceptions import MockServerVerificationError, MockServerConnectionError

try:
    with MockServerClient("localhost", 1080) as client:
        client.verify(HttpRequest(path="/some/path"), times=VerificationTimes(at_least=1))
except MockServerVerificationError as e:
    print(f"Verification failed: {e}")
except MockServerConnectionError as e:
    print(f"Connection failed: {e}")
```

It needs Python 3.9 or later.

A quick start with the request builders, from MockServer's PyPI page:

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

client = MockServerClient("localhost", 1080)

# Create an expectation
client.when(
    HttpRequest.request("/api/users").with_method("GET")
).respond(
    HttpResponse.response('{"users": []}', status_code=200)
)

# Verify the request was received
client.verify(
    HttpRequest.request("/api/users").with_method("GET")
)

# Reset
client.reset()
client.close()
```

and the async one, run as a program:

```python
import asyncio
from mockserver import AsyncMockServerClient, HttpRequest, HttpResponse

async def main():
    async with AsyncMockServerClient("localhost", 1080) as client:
        await client.when(
            HttpRequest.request("/api/data")
        ).respond(
            HttpResponse.response('{"key": "value"}')
        )

asyncio.run(main())
```

The client also ships a **pytest fixture**, registered when the package is installed, so a test can ask for a ready,
reset client with no `conftest.py`. The `mockserver` fixture connects to a running server when `MOCKSERVER_HOST` and
`MOCKSERVER_PORT` are set, and resets it before and after every test:

```python
from mockserver import HttpRequest, HttpResponse

def test_hello(mockserver):
    mockserver.when(
        HttpRequest(path="/hello")
    ).respond(
        HttpResponse(status_code=200, body="world")
    )
```

> [!WARNING]
> **Not in this server.** Without `MOCKSERVER_HOST` and `MOCKSERVER_PORT`, the fixture launches MockServer's
> self-contained binary for the test session, as `mockserver.launcher.start(port=1080)` does: that is Java MockServer.
> Start this server and set the two variables (for example `MOCKSERVER_HOST=localhost MOCKSERVER_PORT=1080`).

## Ruby

MockServer's Ruby client has a fluent builder DSL and WebSocket callbacks:

- **`MockServer::Client`** — makes HTTP requests to a running server

It is the [`mockserver-client`](https://rubygems.org/gems/mockserver-client) gem. Install it from the command line:

```sh
gem install mockserver-client
```

or add it to your `Gemfile`:

```ruby
gem 'mockserver-client', '~> 9.2'
```

The client takes a block, and cleans up after it:

```ruby
require 'mockserver-client'

MockServer::Client.new('localhost', 1080) do |client|
  client.when(
    MockServer::HttpRequest.new(path: '/hello')
  ).respond(
    MockServer::HttpResponse.new(body: 'world')
  )
end
```

You can `include MockServer` to use shorter class names (`HttpRequest` instead of `MockServer::HttpRequest`). The
examples below do.

A failed verification raises `MockServer::VerificationError`; a failed connection raises `MockServer::ConnectionError`:

```ruby
require 'mockserver-client'
include MockServer

MockServer::Client.new('localhost', 1080) do |client|
  client.verify(HttpRequest.new(path: '/some/path'), times: VerificationTimes.at_least(1))
rescue MockServer::VerificationError => e
  puts "Verification failed: #{e.message}"
rescue MockServer::ConnectionError => e
  puts "Connection failed: #{e.message}"
end
```

It needs Ruby 3.0 or later.

A quick start with the request builders, from MockServer's RubyGems page:

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)

# Create an expectation
client.when(
  MockServer::HttpRequest.request(path: '/hello').with_method('GET')
).respond(
  MockServer::HttpResponse.response(body: 'world', status_code: 200)
)

# Verify the request was received
client.verify(
  MockServer::HttpRequest.request(path: '/hello'),
  times: MockServer::VerificationTimes.at_least(1)
)

# Reset
client.reset
client.close
```

> [!WARNING]
> **Not in this server.** The gem's `MockServer::BinaryLauncher.start(port: 1080)` downloads and runs MockServer's
> self-contained binary, which is Java MockServer. Start this server instead
> ([Running the server](running.md#run-via-a-client-library-binary-bundle)).

## Go

MockServer's Go client has a fluent builder API and no third-party dependencies (the standard library's `net/http`
and `encoding/json` only):

- **`mockserver.Client`** — makes HTTP requests to a running server

It is the module
[`github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9`](https://pkg.go.dev/github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9).
Install it with `go get`:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0
```

Create an expectation with the fluent API:

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().Method("GET").Path("/hello"),
).Respond(
    mockserver.Response().StatusCode(200).Body("world"),
)
```

A failed verification returns a `*mockserver.VerificationError`:

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtLeast(1),
)
if err != nil {
    log.Fatal(err)
}
```

It needs Go 1.21 or later; the module is published from MockServer 9.2.0 on (tag `mockserver-client-go/v9.2.0`).

A whole program, from MockServer's pkg.go.dev page:

```go
package main

import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func main() {
    client := mockserver.New("localhost", 1080)

    // Create an expectation
    _, err := client.When(
        mockserver.Request().Method("GET").Path("/hello"),
    ).Respond(
        mockserver.Response().StatusCode(200).Body("world"),
    )
    if err != nil {
        log.Fatal(err)
    }

    // Verify the request was received at least once
    if err := client.Verify(
        mockserver.Request().Path("/hello"),
        mockserver.AtLeast(1),
    ); err != nil {
        log.Fatal(err)
    }

    // Reset
    client.Reset()
}
```

> [!WARNING]
> **Not in this server.** The module's `mockserver.StartServer(1080, "", nil)` downloads and runs MockServer's
> self-contained binary, which is Java MockServer. Start this server instead
> ([Running the server](running.md#run-via-a-client-library-binary-bundle)).

## .NET

MockServer's .NET client has a fluent builder API, with a synchronous and an async form of every operation:

- **`MockServerClient`** — makes HTTP requests to a running server

The NuGet package is [`MockServerClient`](https://www.nuget.org/packages/MockServerClient); the assembly and the C#
namespace are `MockServer.Client`. Install it with `dotnet add`:

```sh
dotnet add package MockServerClient
```

or with a `PackageReference` in your `.csproj`:

```xml
<PackageReference Include="MockServerClient" Version="9.2.0" />
```

The package is published from MockServer 9.2.0 on.

Create an expectation with the fluent API:

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request()
        .WithMethod("GET")
        .WithPath("/hello")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithBody("world")
);
```

A failed verification throws `VerificationException`; a failed connection throws `MockServerClientException`:

```csharp
using MockServer.Client;
using MockServer.Client.Models;
using MockServer.Client.Exceptions;

try
{
    using var client = new MockServerClient("localhost", 1080);
    client.Verify(
        HttpRequest.Request().WithPath("/some/path"),
        VerificationTimes.AtLeastTimes(1)
    );
}
catch (VerificationException e)
{
    Console.WriteLine($"Verification failed: {e.Message}");
}
catch (MockServerClientException e)
{
    Console.WriteLine($"Connection failed: {e.Message}");
}
```

Every operation has an async form:

```csharp
await client.VerifyAsync(
    HttpRequest.Request().WithPath("/hello"),
    VerificationTimes.AtLeastTimes(1)
);
```

It targets .NET Standard 2.0 (.NET Framework 4.6.1 and later, .NET Core 2.0 and later, Mono 5.4 and later) and
.NET 8.0.

> [!WARNING]
> **Not in this server.** The package's `MockServerBinaryLauncher.Start(port: 1080)` downloads and runs MockServer's
> self-contained binary, which is Java MockServer. Start this server instead
> ([Running the server](running.md#run-via-a-client-library-binary-bundle)).

## Rust

MockServer's Rust client has a fluent builder API on the blocking `reqwest` client, so it needs no async runtime:

- **`MockServerClient`** — makes HTTP requests to a running server

It is the [`mockserver-client`](https://crates.io/crates/mockserver-client) crate. Add it to your `Cargo.toml`, under
`[dev-dependencies]` for tests:

```toml
[dev-dependencies]
mockserver-client = "9.2.0"
```

or under `[dependencies]` for code outside tests.

Create an expectation with the fluent API:

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(HttpRequest::new().method("GET").path("/hello"))
    .respond(HttpResponse::new().status_code(200).body("world"))
    .unwrap();
```

A failed verification returns `Err(Error::VerificationFailure)`:

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::at_least(1),
).unwrap();
```

It needs the Rust 2021 edition; the crate is published from MockServer 9.2.0 on.

A whole program, from MockServer's crates.io page:

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

fn main() -> mockserver_client::Result<()> {
    let client = ClientBuilder::new("localhost", 1080).build()?;

    // Create an expectation
    client.when(HttpRequest::new().method("GET").path("/hello"))
        .respond(HttpResponse::new().status_code(200).body("world"))?;

    // Verify the request was received
    client.verify(
        HttpRequest::new().path("/hello"),
        VerificationTimes::at_least(1),
    )?;

    // Reset
    client.reset()?;
    Ok(())
}
```

> [!WARNING]
> **Not in this server.** The crate's `mockserver_client::launcher::start(1080)` downloads and runs MockServer's
> self-contained binary, which is Java MockServer. Start this server instead
> ([Running the server](running.md#run-via-a-client-library-binary-bundle)).

## PHP

MockServer's PHP client has a fluent builder API, on Guzzle:

- **`MockServerClient`** — makes HTTP requests to a running server

It is the [`mock-server/mockserver-client`](https://packagist.org/packages/mock-server/mockserver-client) package on
Packagist, and needs Composer. Install it:

```sh
composer require mock-server/mockserver-client
```

Create an expectation with the fluent API:

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()->method('GET')->path('/hello')
)->respond(
    HttpResponse::response()->statusCode(200)->body('world')
);
```

A failed verification throws `MockServer\Exception\VerificationException`; a failed connection throws
`MockServer\Exception\ConnectionException`:

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;
use MockServer\Exception\VerificationException;
use MockServer\Exception\ConnectionException;

try {
    $client = new MockServerClient('localhost', 1080);
    $client->verify(
        HttpRequest::request()->path('/some/path'),
        VerificationTimes::atLeast(1)
    );
} catch (VerificationException $e) {
    echo "Verification failed: " . $e->getMessage();
} catch (ConnectionException $e) {
    echo "Connection failed: " . $e->getMessage();
}
```

It needs PHP 8.1 or later; the package is published from MockServer 9.2.0 on.

A whole script, from MockServer's Packagist page:

```php
<?php

use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

// Connect to the server
$client = new MockServerClient('localhost', 1080);

// Create an expectation
$client->when(
    HttpRequest::request()->method('GET')->path('/hello')
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->header('Content-Type', 'application/json')
        ->body('{"message":"world"}')
);

// Verify the request was received
$client->verify(
    HttpRequest::request()->path('/hello'),
    VerificationTimes::atLeast(1)
);

// Reset
$client->reset();
```

The PHP client has no binary launcher. Start the server as the image
(`docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1`) or the binary
([Running the server](running.md)).

## Client code examples

The same operations in every client. The Java examples use these static imports:

```java
import static org.mockserver.model.Cookie.cookie;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.Parameter.param;
```

The *Java: ClientAndServer* tabs start a server in the test JVM: with the [Java launcher](../java-launcher.md) in place
of `mockserver-netty`, that server is this one ([Running the server](running.md#client-api-starting-and-stopping)).

### Create expectation

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("GET")
            .withPath("/view/cart")
            .withCookies(
                cookie("session", "4930456C-C718-476F-971F-CB8E047AB349")
            )
            .withQueryStringParameters(
                param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
            )
    )
    .respond(
        response()
            .withBody("some_response_body")
    );
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080)
    .when(
        request()
            .withMethod("GET")
            .withPath("/view/cart")
            .withCookies(
                cookie("session", "4930456C-C718-476F-971F-CB8E047AB349")
            )
            .withQueryStringParameters(
                param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
            )
    )
    .respond(
        response()
            .withBody("some_response_body")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .mockAnyResponse({
    "httpRequest": {
      "method": "GET",
      "path": "/view/cart",
      "queryStringParameters": {
        "cartId": ["055CA455-1DF7-45BB-8535-4F83E7266092"]
      },
      "cookies": {
        "session": "4930456C-C718-476F-971F-CB8E047AB349"
      }
    },
    "httpResponse": {
      "body": "some_response_body"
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

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .mockAnyResponse({
      "httpRequest": {
        "method": "GET",
        "path": "/view/cart",
        "queryStringParameters": {
          "cartId": ["055CA455-1DF7-45BB-8535-4F83E7266092"]
        },
        "cookies": {
          "session": "4930456C-C718-476F-971F-CB8E047AB349"
        }
      },
      "httpResponse": {
        "body": "some_response_body"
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
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, KeyToMultiValue

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="GET",
        path="/view/cart",
        cookies=[KeyToMultiValue(name="session", values=["4930456C-C718-476F-971F-CB8E047AB349"])],
        query_string_parameters=[KeyToMultiValue(name="cartId", values=["055CA455-1DF7-45BB-8535-4F83E7266092"])]
    )
).respond(
    HttpResponse(body="some_response_body")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(
    method: 'GET',
    path: '/view/cart',
    cookies: [{ name: 'session', values: ['4930456C-C718-476F-971F-CB8E047AB349'] }],
    query_string_parameters: [{ name: 'cartId', values: ['055CA455-1DF7-45BB-8535-4F83E7266092'] }]
  )
).respond(
  HttpResponse.new(body: 'some_response_body')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().
        Method("GET").
        Path("/view/cart").
        Cookie("session", "4930456C-C718-476F-971F-CB8E047AB349").
        QueryStringParameter("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092"),
).Respond(
    mockserver.Response().Body("some_response_body"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Upsert(new Expectation
{
    HttpRequest = new HttpRequest
    {
        Method = "GET",
        Path = "/view/cart",
        QueryStringParameters = new Dictionary<string, List<string>>
        {
            { "cartId", new List<string> { "055CA455-1DF7-45BB-8535-4F83E7266092" } }
        },
        Cookies = new Dictionary<string, string>
        {
            { "session", "4930456C-C718-476F-971F-CB8E047AB349" }
        }
    },
    HttpResponse = new HttpResponse { Body = "some_response_body" }
});
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(
    HttpRequest::new()
        .method("GET")
        .path("/view/cart")
        .query_param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
        .cookie("session", "4930456C-C718-476F-971F-CB8E047AB349"),
).respond(
    HttpResponse::new().body("some_response_body"),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()
        ->method('GET')
        ->path('/view/cart')
        ->cookie('session', '4930456C-C718-476F-971F-CB8E047AB349')
        ->queryStringParameter('cartId', '055CA455-1DF7-45BB-8535-4F83E7266092')
)->respond(
    HttpResponse::response()->body('some_response_body')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "method" : "GET",
    "path" : "/view/cart",
    "queryStringParameters" : {
      "cartId" : [ "055CA455-1DF7-45BB-8535-4F83E7266092" ]
    },
    "cookies" : {
      "session" : "4930456C-C718-476F-971F-CB8E047AB349"
    }
  },
  "httpResponse" : {
    "body" : "some_response_body"
  }
}'
```

<!-- /tabs -->

### Create expectation over TLS

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080)
    .withSecure(true)
    .when(
        request()
            .withMethod("GET")
            .withPath("/view/cart")
            .withCookies(
                cookie("session", "4930456C-C718-476F-971F-CB8E047AB349")
            )
            .withQueryStringParameters(
                param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
            )
    )
    .respond(
        response()
            .withBody("some_response_body")
    );
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080)
    .withSecure(true)
    .when(
        request()
            .withMethod("GET")
            .withPath("/view/cart")
            .withCookies(
                cookie("session", "4930456C-C718-476F-971F-CB8E047AB349")
            )
            .withQueryStringParameters(
                param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
            )
    )
    .respond(
        response()
            .withBody("some_response_body")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080, undefined, true)
  .mockAnyResponse({
    "httpRequest": {
      "method": "GET",
      "path": "/view/cart",
      "queryStringParameters": {
        "cartId": ["055CA455-1DF7-45BB-8535-4F83E7266092"]
      },
      "cookies": {
        "session": "4930456C-C718-476F-971F-CB8E047AB349"
      }
    },
    "httpResponse": {
      "body": "some_response_body"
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
from mockserver import MockServerClient, HttpRequest, HttpResponse, KeyToMultiValue

client = MockServerClient("localhost", 1080, secure=True, tls_verify=False)
client.when(
    HttpRequest(
        method="GET",
        path="/view/cart",
        cookies=[KeyToMultiValue(name="session", values=["4930456C-C718-476F-971F-CB8E047AB349"])],
        query_string_parameters=[KeyToMultiValue(name="cartId", values=["055CA455-1DF7-45BB-8535-4F83E7266092"])]
    )
).respond(
    HttpResponse(body="some_response_body")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080, secure: true, tls_verify: false)
client.when(
  HttpRequest.new(
    method: 'GET',
    path: '/view/cart',
    cookies: [{ name: 'session', values: ['4930456C-C718-476F-971F-CB8E047AB349'] }],
    query_string_parameters: [{ name: 'cartId', values: ['055CA455-1DF7-45BB-8535-4F83E7266092'] }]
  )
).respond(
  HttpResponse.new(body: 'some_response_body')
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080, mockserver.WithTLS())
client.When(
    mockserver.Request().
        Method("GET").
        Path("/view/cart").
        Cookie("session", "4930456C-C718-476F-971F-CB8E047AB349").
        QueryStringParameter("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092"),
).Respond(
    mockserver.Response().Body("some_response_body"),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080, secure: true);
client.When(
    HttpRequest.Request()
        .WithMethod("GET")
        .WithPath("/view/cart")
        .WithQueryStringParameter("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092")
).Respond(
    HttpResponse.Response().WithBody("some_response_body")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};

let client = ClientBuilder::new("localhost", 1080)
    .secure(true)
    .tls_verify(false)
    .build()
    .unwrap();
client.when(
    HttpRequest::new()
        .method("GET")
        .path("/view/cart")
        .query_param("cartId", "055CA455-1DF7-45BB-8535-4F83E7266092"),
).respond(
    HttpResponse::new().body("some_response_body"),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080, secure: true, guzzleOptions: [
    'verify' => false,
]);
$client->when(
    HttpRequest::request()
        ->method('GET')
        ->path('/view/cart')
        ->queryStringParameter('cartId', '055CA455-1DF7-45BB-8535-4F83E7266092')
)->respond(
    HttpResponse::response()->body('some_response_body')
);
```

**REST API**

```bash
curl -v -k -X PUT "https://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "method" : "GET",
    "path" : "/view/cart",
    "queryStringParameters" : {
      "cartId" : [ "055CA455-1DF7-45BB-8535-4F83E7266092" ]
    },
    "cookies" : {
      "session" : "4930456C-C718-476F-971F-CB8E047AB349"
    }
  },
  "httpResponse" : {
    "body" : "some_response_body"
  }
}'
```

<!-- /tabs -->

### Verify requests

<!-- example-setup
curl -s "http://localhost:1080/some/path"
curl -s "http://localhost:1080/some/path"
-->

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.atLeast(2)
    );
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.atLeast(2)
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    }, 2)
  .then(
    function () {
      console.log("request found at least 2 times");
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .verify(
      {
        'path': '/some/path'
      }, 2)
    .then(
      function () {
        console.log("request found at least 2 times");
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    times=VerificationTimes(at_least=2)
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.verify(
  HttpRequest.new(path: '/some/path'),
  times: VerificationTimes.at_least(2)
)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtLeast(2),
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.AtLeastTimes(2)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::at_least(2),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::atLeast(2)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atLeast": 2
    }
}'
```

<!-- /tabs -->

### Verify request sequence

<!-- example-setup
curl -s "http://localhost:1080/some/path/one"
curl -s "http://localhost:1080/some/path/two"
curl -s "http://localhost:1080/some/path/three"
-->

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path/one"),
        request()
            .withPath("/some/path/two"),
        request()
            .withPath("/some/path/three")
    );
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080)
    .verify(
        request()
            .withPath("/some/path/one"),
        request()
            .withPath("/some/path/two"),
        request()
            .withPath("/some/path/three")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verifySequence(
    {
      'path': '/some/path/one'
    },
    {
      'path': '/some/path/two'
    },
    {
      'path': '/some/path/three'
    }
  )
  .then(
    function () {
      console.log("request sequence found in the order specified");
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .verifySequence(
      {
        'path': '/some/path/one'
      },
      {
        'path': '/some/path/two'
      },
      {
        'path': '/some/path/three'
      }
    )
    .then(
      function () {
        console.log("request sequence found in the order specified");
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
client.verify_sequence(
    HttpRequest(path="/some/path/one"),
    HttpRequest(path="/some/path/two"),
    HttpRequest(path="/some/path/three")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.verify_sequence(
  HttpRequest.new(path: '/some/path/one'),
  HttpRequest.new(path: '/some/path/two'),
  HttpRequest.new(path: '/some/path/three')
)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
err := client.VerifySequence(
    mockserver.Request().Path("/some/path/one"),
    mockserver.Request().Path("/some/path/two"),
    mockserver.Request().Path("/some/path/three"),
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.VerifySequence(
    HttpRequest.Request().WithPath("/some/path/one"),
    HttpRequest.Request().WithPath("/some/path/two"),
    HttpRequest.Request().WithPath("/some/path/three")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify_sequence(vec![
    HttpRequest::new().path("/some/path/one"),
    HttpRequest::new().path("/some/path/two"),
    HttpRequest::new().path("/some/path/three"),
]).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->verifySequence(
    HttpRequest::request()->path('/some/path/one'),
    HttpRequest::request()->path('/some/path/two'),
    HttpRequest::request()->path('/some/path/three')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verifySequence" -d '{
   "httpRequests":[
      {
         "path":"/some/path/one"
      },
      {
         "path":"/some/path/two"
      },
      {
         "path":"/some/path/three"
      }
   ]
}'
```

<!-- /tabs -->

### Retrieve recorded requests

<!-- tabs -->

**Java: MockServerClient**

```java
HttpRequest[] recordedRequests = new MockServerClient("localhost", 1080)
    .retrieveRecordedRequests(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**Java: ClientAndServer**

```java
HttpRequest[] recordedRequests = new ClientAndServer(1080)
    .retrieveRecordedRequests(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .retrieveRecordedRequests({
    "path": "/some/path",
    "method": "POST"
  })
  .then(
    function (recordedRequests) {
      console.log(JSON.stringify(recordedRequests));
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .retrieveRecordedRequests({
      "path": "/some/path",
      "method": "POST"
    })
    .then(
      function (recordedRequests) {
        console.log(JSON.stringify(recordedRequests));
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
recorded_requests = client.retrieve_recorded_requests(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
recorded_requests = client.retrieve_recorded_requests(
  request: HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
recordedRequests, err := client.RetrieveRecordedRequests(
    mockserver.Request().Path("/some/path").Method("POST"),
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var recordedRequests = client.RetrieveRecordedRequests(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded_requests = client.retrieve_recorded_requests(
    Some(&HttpRequest::new().path("/some/path").method("POST")),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$recordedRequests = $client->retrieveRecordedRequests(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve recorded expectations

<!-- tabs -->

**Java: MockServerClient**

```java
Expectation[] recordedExpectations = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**Java: ClientAndServer**

```java
Expectation[] recordedExpectations = new ClientAndServer(1080)
    .retrieveRecordedExpectations(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .retrieveRecordedExpectations({
    "path": "/some/path",
    "method": "POST"
  })
  .then(
    function (recordedExpectations) {
      console.log(JSON.stringify(recordedExpectations));
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .retrieveRecordedExpectations({
      "path": "/some/path",
      "method": "POST"
    })
    .then(
      function (recordedExpectations) {
        console.log(JSON.stringify(recordedExpectations));
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
recorded_expectations = client.retrieve_recorded_expectations(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
recorded_expectations = client.retrieve_recorded_expectations(
  request: HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
recordedExpectations, err := client.RetrieveRecordedExpectations(
    mockserver.Request().Path("/some/path").Method("POST"),
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var recordedExpectations = client.RetrieveRecordedExpectations(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let recorded_expectations = client.retrieve_recorded_expectations(
    Some(&HttpRequest::new().path("/some/path").method("POST")),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$recordedExpectations = $client->retrieveRecordedExpectations(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Retrieve recorded log messages

<!-- tabs -->

**Java: MockServerClient**

```java
// retrieveLogMessagesArray returns a String[] of formatted log messages;
// use retrieveLogMessages(...) for a single String containing all messages
String[] logMessages = new MockServerClient("localhost", 1080)
    .retrieveLogMessagesArray(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**Java: ClientAndServer**

```java
// retrieveLogMessagesArray returns a String[] of formatted log messages;
// use retrieveLogMessages(...) for a single String containing all messages
String[] logMessages = new ClientAndServer(1080)
    .retrieveLogMessagesArray(
        request()
            .withPath("/some/path")
            .withMethod("POST")
    );
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .retrieveLogMessages({
    "path": "/some/path",
    "method": "POST"
  })
  .then(
    function (logMessages) {
      // logMessages is a String[]
      console.log(logMessages);
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .retrieveLogMessages({
      "path": "/some/path",
      "method": "POST"
    })
    .then(
      function (logMessages) {
        // logMessages is a String[]
        console.log(logMessages);
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
log_messages = client.retrieve_log_messages(
    HttpRequest(path="/some/path", method="POST")
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
log_messages = client.retrieve_log_messages(
  request: HttpRequest.new(path: '/some/path', method: 'POST')
)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
logMessages, err := client.RetrieveLogMessages(
    mockserver.Request().Path("/some/path").Method("POST"),
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
var logMessages = client.RetrieveLogMessages(
    HttpRequest.Request().WithPath("/some/path").WithMethod("POST")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let log_messages = client.retrieve_log_messages(
    Some(&HttpRequest::new().path("/some/path").method("POST")),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$logMessages = $client->retrieveLogMessages(
    HttpRequest::request()->path('/some/path')->method('POST')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{
    "path": "/some/path",
    "method": "POST"
}'
```

<!-- /tabs -->

### Clear everything that matches request matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request()
        .withPath("/some/path")
        .withMethod("POST")
);
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080).clear(
    request()
        .withPath("/some/path")
        .withMethod("POST")
);
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({
    'path': '/some/path'
  })
  .then(
    function () {
      console.log("cleared state that matches request matcher");
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .clear({
      'path': '/some/path'
    })
    .then(
      function () {
        console.log("cleared state that matches request matcher");
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
client.clear(HttpRequest(path="/some/path"))
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.clear(HttpRequest.new(path: '/some/path'))
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
err := client.Clear(
    mockserver.Request().Path("/some/path"),
    mockserver.ClearAll,
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Clear(HttpRequest.Request().WithPath("/some/path"));
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(
    Some(&HttpRequest::new().path("/some/path")),
    None,
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->clear(HttpRequest::request()->path('/some/path'));
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

### Clear recorded requests and logs that matches request matcher

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).clear(
    request()
        .withPath("/some/path")
        .withMethod("POST"),
    ClearType.LOG
);
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080).clear(
    request()
        .withPath("/some/path")
        .withMethod("POST"),
    ClearType.LOG
);
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .clear({
    'path': '/some/path'
  }, 'LOG')
  .then(
    function () {
      console.log("cleared state that matches request matcher");
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .clear({
      'path': '/some/path'
    }, 'LOG')
    .then(
      function () {
        console.log("cleared state that matches request matcher");
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)
client.clear(HttpRequest(path="/some/path"), clear_type="LOG")
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.clear(HttpRequest.new(path: '/some/path'), type: 'LOG')
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
err := client.Clear(
    mockserver.Request().Path("/some/path"),
    mockserver.ClearLog,
)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Clear(HttpRequest.Request().WithPath("/some/path"), type: "log");
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, ClearType};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.clear(
    Some(&HttpRequest::new().path("/some/path")),
    Some(ClearType::Log),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;

$client = new MockServerClient('localhost', 1080);
$client->clear(HttpRequest::request()->path('/some/path'), 'LOG');
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/clear?type=log" -d '{
    "path": "/some/path"
}'
```

<!-- /tabs -->

### Reset everything

<!-- tabs -->

**Java: MockServerClient**

```java
new MockServerClient("localhost", 1080).reset();
```

**Java: ClientAndServer**

```java
new ClientAndServer(1080).reset();
```

**JavaScript: Node.js mockserver-client**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .reset()
  .then(
    function () {
      console.log("reset all state");
    },
    function (error) {
      console.log(error);
    }
  );
```

**JavaScript: browser mockServerClient.js**

```javascript
<script src="https://raw.githubusercontent.com/mock-server/mockserver-monorepo/master/mockserver-client-node/mockServerClient.js"></script>
<script>
  mockServerClient("localhost", 1080)
    .reset()
    .then(
      function () {
        console.log("reset all state");
      },
      function (error) {
        console.log(error);
      }
    );
</script>
```

**Python**

```python
from mockserver import MockServerClient

client = MockServerClient("localhost", 1080)
client.reset()
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.reset
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
err := client.Reset()
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
client.Reset();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.reset().unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$client->reset();
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/reset"
```

<!-- /tabs -->

### Bind to additional free port

<!-- tabs -->

**Java: MockServerClient**

```java
List<Integer> boundPorts = new MockServerClient("localhost", 1080).bind(
            0
        );
```

**Java: ClientAndServer**

```java
List<Integer> boundPorts = new ClientAndServer(1080).bind(
            0
        );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .bind([0])
  .then(
    function (boundPorts) {
      console.log(JSON.stringify(boundPorts));
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver import MockServerClient

client = MockServerClient("localhost", 1080)
bound_ports = client.bind(0)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
bound_ports = client.bind(0)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
boundPorts, err := client.Bind(0)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var boundPorts = client.Bind(0);
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let bound_ports = client.bind(&[0]).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$boundPorts = $client->bind(0);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/bind" -d '{
    "ports": [
        0
    ]
}'
```

<!-- /tabs -->

### Bind to additional specified port

<!-- tabs -->

**Java: MockServerClient**

```java
List<Integer> boundPorts = new MockServerClient("localhost", 1080).bind(
            1081, 1082
        );
```

**Java: ClientAndServer**

```java
List<Integer> boundPorts = new ClientAndServer(1080).bind(
            1081, 1082
        );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .bind([1081, 1082])
  .then(
    function (boundPorts) {
      console.log(JSON.stringify(boundPorts));
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver import MockServerClient

client = MockServerClient("localhost", 1080)
bound_ports = client.bind(1081, 1082)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
bound_ports = client.bind(1081, 1082)
```

**Go**

```go
import (
    "log"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

client := mockserver.New("localhost", 1080)
boundPorts, err := client.Bind(1081, 1082)
if err != nil {
    log.Fatal(err)
}
```

**.NET**

```csharp
using MockServer.Client;

using var client = new MockServerClient("localhost", 1080);
var boundPorts = client.Bind(1081, 1082);
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
let bound_ports = client.bind(&[1081, 1082]).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

$client = new MockServerClient('localhost', 1080);
$boundPorts = $client->bind(1081, 1082);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/bind" -d '{
    "ports": [
        1081,
        1082
    ]
}'
```

<!-- /tabs -->

---

*Derived from MockServer's documentation, [MockServer Clients](https://www.mock-server.com/mock_server/mockserver_clients.html),
[Maven](https://www.mock-server.com/where/maven_central.html), [npm](https://www.mock-server.com/where/npm.html),
[PyPI](https://www.mock-server.com/where/pypi.html), [RubyGems](https://www.mock-server.com/where/rubygems.html),
[Go](https://www.mock-server.com/where/go.html), [NuGet](https://www.mock-server.com/where/nuget.html),
[crates.io](https://www.mock-server.com/where/crates.html) and [Packagist](https://www.mock-server.com/where/packagist.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
