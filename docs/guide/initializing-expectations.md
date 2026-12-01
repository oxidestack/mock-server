# Expectation initializers

To ensure expectations are available as soon as mock-server is started it is possible to use an expectation initializer,
there are four options:

- **[initializer class](#expectation-initializer-class)** loaded from the classpath to construct an array of
  expectations
- **[initializer JSON file](#expectation-initializer-json)** loaded from the filesystem containing a serialised
  array of expectations
- **[initializer OpenAPI file](#expectation-initializer-openapi)** loaded from the filesystem containing an OpenAPI
  v3 specification (YAML or JSON)
- **[maven plugin initializer class](#maven-plugin-expectation-initializer-class)** loaded from the classpath to
  add expectations using the MockServerClient

**Note:** all four options require the class or file to be available to the server, i.e. in the local classpath or
filesystem; here the class options are [callback plugins](../callback-plugins.md) or not available, as the sections
below say. To remotely initialise the server a client is required to connect to the server after it has started and
submit one or more expectations.

**Tip:** a [published JSON Schema](#json-schema-for-ide-support) gives JSON initializer files
autocompletion and validation in IDEs such as VS Code and IntelliJ — so you can author expectation files with editor
support and catch mistakes before mock-server loads them.

## Expectation initializer class

> [!WARNING]
> **Differs from MockServer.** `mockserver.initializationClass` names a Java class, which the binary cannot load: here
> it names an initializer that a [callback plugin](../callback-plugins.md) provides. Without one, the server warns
> that the setting has no effect. Use `mockserver.initializationJsonPath` for expectations in a JSON file. See
> [the divergences](../divergences.md) ("Startup with JVM-only input").

mock-server expectations can be initialized when the server starts, using a class, by specified the
**initializationClass** configuration property as described in the [Configuration
Properties](configuration.md) page, for example:

```java
System.setProperty("mockserver.initializationClass", ExpectationInitializerExample.class.getName());
int mockServerPort = new ClientAndServer().getLocalPort();
```

When using Spring's `@MockServerTest`, the initializer class can be configured directly in the annotation:

```java
@MockServerTest("mockserver.initializationClass=org.mockserver.server.initialize.ExpectationInitializerExample")
@ExtendWith(SpringExtension.class) // JUnit 5; use @RunWith(SpringRunner.class) on JUnit 4
public class MyTest {
    private MockServerClient mockServerClient;  // auto-injected with expectations already loaded
}
```

The class must implement the **org.mockserver.server.initialize.ExpectationInitializer** interface and have a default
constructor with zero arguments, for example:

```java
public class ExpectationInitializerExample implements ExpectationInitializer {
    @Override
    public Expectation[] initializeExpectations() {
        return new Expectation[]{
            new Expectation(
                request()
                    .withPath("/simpleFirst")
            )
                .thenRespond(
                response()
                    .withBody("some first response")
            ),
            new Expectation(
                request()
                    .withPath("/simpleSecond")
            )
                .thenRespond(
                response()
                    .withBody("some second response")
            )
        };
    }
}
```

## Expectation initializer JSON

mock-server expectations can be initialized when the server starts, using a JSON file, by specified the
**initializationJsonPath** configuration property as described in the [Configuration
Properties](configuration.md) page, for example:

```bash
mock-server -Dmockserver.initializationJsonPath="org/mockserver/server/initialize/initializerJson.json" -serverPort 1080 -logLevel INFO
```

**initializationJsonPath** supports:

- relative or absolute paths
- both filesystem and classpath locations
- multiple files by using glob patterns that can expand a wildcard pattern into a list of paths that match the given
  pattern using characters such as *, **, ?, [] and {}, for more details see [glob
  patterns](#multiple-files-glob-patterns)

**Lint on load:** each time a JSON initializer file loads, at start-up and on every reload of a watched file,
mock-server checks its expectations for mistakes that stop them matching, such as an expectation shadowed by one earlier
in the same file or a path without a leading `/`. Every expectation is still loaded; any problems are written to the log
as one `WARN` naming the file (see [Linting expectations](troubleshooting-matching.md#linting-expectations)).

**Supported action types in JSON initializer files:** any expectation action that can be expressed in JSON is supported
— the JSON initializer accepts the same expectation shape as the REST API and Java client. This includes, but is not
limited to, `httpResponse`, `httpResponseTemplate`, `httpResponseClassCallback`, `httpForward`, `httpForwardTemplate`,
`httpForwardClassCallback`, `httpForwardWithFallback`, `httpForwardValidateAction`, `httpOverrideForwardedRequest`,
`httpError`, `httpSseResponse`, `grpcStreamResponse`, and `grpcBidiResponse`, as well as `beforeActions`,
`afterActions`, and `steps`.

The exception is the WebSocket-based object callbacks (`httpResponseObjectCallback` and `httpForwardObjectCallback`):
although they serialise to JSON, they cannot do anything useful when loaded from an initializer file because they
require an active WebSocket connection from a running client to dispatch to.

The JSON file should contain an array of serialised expectations, for example:

```json
[
  {
    "httpRequest": {
      "path": "/simpleFirst"
    },
    "httpResponse": {
      "body": "some first response"
    }
  },
  {
    "httpRequest": {
      "path": "/simpleSecond"
    },
    "httpResponse": {
      "body": "some second response"
    }
  }
]
```

### JSON schema for IDE support

A self-contained JSON Schema is published for mock-server expectations, providing autocompletion and validation in IDEs
such as VS Code, IntelliJ, and any editor that supports [JSON Schema](https://json-schema.org/).

The schema is available at:

- **Single expectation:**
  [https://www.mock-server.com/schema/expectation.json](https://www.mock-server.com/schema/expectation.json)
- **Array of expectations:**
  [https://www.mock-server.com/schema/expectations.json](https://www.mock-server.com/schema/expectations.json)

The schema is also registered with the [JSON Schema Store](https://www.schemastore.org/json/), which means IDEs will
automatically apply the schema to files matching these patterns:

- `mockserverInitialization.json` — the default mock-server initialization file
- `*mockserver*Initialization.json` — any initialization file containing "mockserver" and "Initialization" in the name
- `mockserver*.json` — any JSON file starting with "mockserver"

To manually reference the schema in a JSON file, add a `$schema` property at the top level:

```jsonc
{
  "$schema": "https://www.mock-server.com/schema/expectations.json",
  ...
}
```

### Multiple files (glob patterns)

- The * character matches zero or more characters of a name component without crossing directory boundaries.
- The ** characters matches zero or more characters crossing directory boundaries.
- The ? character matches exactly one character of a name component.
- The backslash character (\) is used to escape characters that would otherwise be interpreted as special characters.
  The expression \\ matches a single backslash and "\{" matches a left brace for example.
- The [ ] characters are a bracket expression that match a single character of a name component out of a set of
  characters. For example, [abc] matches "a", "b", or "c". The hyphen (-) may be used to specify a range so [a-z]
  specifies a range that matches from "a" to "z" (inclusive). These forms can be mixed so [abce-g] matches "a", "b",
  "c", "e", "f" or "g". If the character after the [ is a ! then it is used for negation so [!a-c] matches any character
  except "a", "b", or "c".
- Within a bracket expression the *, ? and \ characters match themselves. The (-) character matches itself if it is the
  first character within the brackets, or the first character after the ! if negating.
- The { } characters are a group of subpatterns, where the group matches if any subpattern in the group matches. The ","
  character is used to separate the subpatterns. Groups cannot be nested.

## Expectation initializer file watcher

If a JSON expectation initializer or OpenAPI initializer is specified, a file watcher can be enabled that watches for
changes in the initialization files and updates the expectations when a file is modified. Changes are detected at most
after 5 seconds if the file contents has changed.

If enabled the initialization JSON and OpenAPI files will be watched for changes, any changes found will result in
expectations being created, removed or updated by matching against their key.

If two expectations have the same `id`, in one file or in several files, the last one is kept, as when they are sent to
`PUT /mockserver/expectation`. It is matched in the place of the first one. `mockserver lint` reports each replaced
expectation as `DUPLICATE_ID`, and the `WARN` logged each time a file loads reports each expectation replaced within
that file.

The order of expectations in the file is the order in which they are created if they are new, however, re-ordering
existing expectations does not change the order they are matched against incoming requests.

```bash
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_INITIALIZATION_JSON_PATH=mockserverInitialization.json \
mock-server -serverPort 1080,1081 -logLevel INFO
```

or

```bash
mock-server \
-Dmockserver.watchInitializationJson=true \
-Dmockserver.initializationJsonPath=mockserverInitialization.json \
-serverPort 1080,1081 -logLevel INFO
```

## Expectation initializer OpenAPI

mock-server expectations can be initialized when the server starts, using an OpenAPI v3 specification file (YAML or
JSON), by specifying the **initializationOpenAPIPath** configuration property as described in the [Configuration
Properties](configuration.md) page, for
example:

```bash
mock-server -Dmockserver.initializationOpenAPIPath="/config/petstore.yaml" -serverPort 1080 -logLevel INFO
```

mock-server will generate an expectation for each operation defined in the OpenAPI spec, with example responses derived
from the schema definitions.

**initializationOpenAPIPath** supports:

- relative or absolute paths
- both filesystem and classpath locations
- YAML (.yaml, .yml) and JSON (.json) OpenAPI v3 specifications
- multiple files by using glob patterns (see [glob patterns](#multiple-files-glob-patterns))

This can also be used with environment variables, which is particularly useful with Docker:

```bash
MOCKSERVER_INITIALIZATION_OPENAPI_PATH=/config/petstore.yaml \
mock-server -serverPort 1080,1081 -logLevel INFO
```

Both **initializationJsonPath** and **initializationOpenAPIPath** can be used together. JSON expectations are loaded
first, followed by OpenAPI expectations.

The file watcher (**watchInitializationJson**) also monitors OpenAPI files for changes when enabled.

## Clustering mock-server

mock-server supports a very high request throughput ([Performance](performance.md)) from a single node. When you need high availability,
horizontal scale beyond one node, or zero-downtime rolling updates, mock-server can run as a cluster so that all nodes
share state.

There are two ways to cluster mock-server. For the full deployment guide — architecture diagrams, Docker Compose and
Helm examples, and a decision table — see [Centralised deployment](centralised-deployment.md).

### Infinispan state backend (recommended)

The production-grade approach uses an embedded [Infinispan](https://infinispan.org/) state backend that replicates state
synchronously across all nodes over JGroups. Expectations, scenario state, CRUD entity stores, and chaos profiles are
visible on every node immediately after any write, and per-expectation `Times` match limits are enforced cluster-wide.
No shared filesystem is required.

> [!NOTE]
> **Only in this server.** Clustering is built into the binary and into every image
> (`quay.io/oxidestack/mock-server:9.2.0-rc.1` included): there is no `mockserver-state-infinispan` module to add, no
> `clustered` image to choose, and no JVM to give memory outside the heap. MockServer clusters only with that module on
> its class path, which its `-clustered` image (`mockserver/mockserver:clustered-9.2.0`) bundles, and asks for at least
> 768 MiB of container memory per clustered node. The nodes speak the JGroups and Infinispan wire protocols
> MockServer's nodes do; [the divergences](../divergences.md) list the JGroups protocols `clusterTransportConfig` may
> name ("`clusterTransportConfig` naming a JGroups protocol other than TCP, …").

It is enabled with three properties:

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | Set to `infinispan` to enable the clustered backend. |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | Set to `true` to activate the JGroups transport and state replication across nodes. |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | Cluster identifier. All nodes that should share state must use the same value. |

**Note:** as with the file-based approach below, the request log and verification ring buffer are **node-local by
default** — a `verify()` call only checks the node that received it. To make `verify` and retrieval of recorded requests
aggregate across the whole cluster, enable [cluster verify fan-in](configuration.md): set `clusterVerifyFanIn=true` and
list the other nodes' base URLs in `clusterVerifyFanInPeers` (for example
`http://mockserver-1:1080,http://mockserver-2:1080`). Each node then asks its peers for their local records and counts
matching requests across the whole fleet before evaluating the verification (count-based verifications such as
`exactly`/`atLeast`/`atMost` only; ordered `verify` sequences and the live dashboard traffic view remain node-local). If
your control plane is authenticated (bearer token, JWT, or OIDC), also set `clusterFanInPeerAuthToken` (the same value
on every node) to the credential each node should present to its peers — for example `Bearer <jwt>` — otherwise the
cross-node queries are rejected and the verify/retrieve fails. The [Centralised deployment](centralised-deployment.md) page covers this constraint
and the full Docker Compose and Kubernetes/Helm setup.

### Shared filesystem (simpler alternative)

A simpler alternative that needs no transport between the nodes is to have several non-clustered nodes share their
expectations through a common read-write filesystem and identical persistence configuration. State is reconciled by
writing to and re-reading the shared file rather than by live replication, so propagation is eventual rather than
synchronous. This suits modest fleets where a shared volume is already available.

To create a file-based mock-server cluster all instances need to:

- share a read-write file system i.e. same physical / virtual machine,
  [NFS](https://en.wikipedia.org/wiki/Network_File_System), [AWS EFS](https://aws.amazon.com/efs/), [Azure
  Files](https://docs.microsoft.com/en-us/azure/storage/files/), etc
- configure identical [expectation initialiser](#expectation-initializer-json) and [expectation
  persistence](persisting-expectations.md)
- bind to a free port i.e. separate ports if on same physical / virtual machine

Each node could be configured as follows (adjusting the port as necessary):

```bash
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_INITIALIZATION_JSON_PATH=mockserverInitialization.json \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=mockserverInitialization.json \
mock-server -serverPort 1080 -logLevel INFO
```

or

```bash
mock-server \
-Dmockserver.watchInitializationJson=true \
-Dmockserver.initializationJsonPath=mockserverInitialization.json \
-Dmockserver.persistExpectations=true \
-Dmockserver.persistedExpectationsPath=mockserverInitialization.json \
-serverPort 1080 -logLevel INFO
```

## Maven plugin expectation initializer class

> [!WARNING]
> **Not in this server.** MockServer's Maven plugin starts Java MockServer, not this server, and a
> `PluginExpectationInitializer` is a Java class run in Maven's JVM: see
> [Running the server](running.md#maven-plugin) for what to use instead. A JSON initializer
> (`initializationJsonPath`) works with every way of starting this server.

If MockServer is started using the [Maven Plugin](running.md#maven-plugin) a **initializationClass** property can be
specified to initialize expectations, when MockServer starts.

**Note:** the plugin must be started during the **process-test-classes** to ensure that the initialization class has
been compiled from either **src/main/java** or **src/test/java** locations. In addition the initializer can only be used
with **start** and **run** goals, it will not work with the **runForked** goal as a JVM is forked with a separate
classpath. (required: false, default: false)

The following section from a pom.xml shows how the [Maven Plugin](running.md#maven-plugin) can be configured to specify
an **initializationClass**:

```xml
<plugin>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-maven-plugin</artifactId>
    <version>9.2.0</version>
    <configuration>
        <serverPort>1080</serverPort>
        <logLevel>DEBUG</logLevel>
        <initializationClass>org.mockserver.maven.ExampleInitializationClass</initializationClass>
    </configuration>
    <executions>
        <execution>
            <id>process-test-classes</id>
            <phase>process-test-classes</phase>
            <goals>
                <goal>start</goal>
            </goals>
        </execution>
        <execution>
            <id>verify</id>
            <phase>verify</phase>
            <goals>
                <goal>stop</goal>
            </goals>
        </execution>
    </executions>
</plugin>
```

**Note:** the `initializationJson` parameter in the Maven plugin also supports [glob
patterns](#multiple-files-glob-patterns), allowing you to load expectations from multiple files using
wildcards. For example:

```xml
<configuration>
    <serverPort>1080</serverPort>
    <initializationJson>src/test/resources/expectations/**/*.json</initializationJson>
</configuration>
```

The class must implement the **org.mockserver.client.initialize.PluginExpectationInitializer** interface and have a
default constructor with zero arguments, for example:

```java
public class ExampleInitializationClass implements PluginExpectationInitializer {

    @Override
    public void initializeExpectations(MockServerClient mockServerClient) {
        mockServerClient
                .when(
                        request()
                                .withPath("/simpleFirst")
                )
                .respond(
                        response()
                                .withBody("some first response")
                );
        mockServerClient
                .when(
                        request()
                                .withPath("/simpleSecond")
                )
                .respond(
                        response()
                                .withBody("some second response")
                );
    }
}
```

## Initialization & persistence configuration

### Expectation initialization class

> [!WARNING]
> **Differs from MockServer.** `mockserver.initializationClass` names a Java class, which the binary cannot load: here
> it names an initializer that a [callback plugin](../callback-plugins.md) provides. Without one, the server warns
> that the setting has no effect. Use `mockserver.initializationJsonPath` for expectations in a JSON file. See
> [the divergences](../divergences.md) ("Startup with JVM-only input").

The class (and package) used to initialize expectations in mock-server at startup, if set mock-server will load and call
this class to initialise expectations when is starts.

Type: string Default: null

Java Code:

```java
ConfigurationProperties.initializationClass(String initializationClass)
```

System Property:

```text
-Dmockserver.initializationClass=...
```

Environment Variable:

```text
MOCKSERVER_INITIALIZATION_CLASS=...
```

Property File:

```text
mockserver.initializationClass=...
```

Spring `@MockServerTest`:

```java
@MockServerTest("mockserver.initializationClass=org.mockserver.server.initialize.ExpectationInitializerExample")
```

Example:

```text
-Dmockserver.initializationClass="org.mockserver.server.initialize.ExpectationInitializerExample"
```

### Expectation initialization JSON file path

The path to the json file used to initialize expectations in mock-server at startup, if set mock-server will load this
file and initialise expectations for each item in the file when is starts.

The expected format of the file is a JSON array of expectations, as per the [REST API format](api.md)

Type: string Default: null

Java Code:

```java
ConfigurationProperties.initializationJsonPath(String initializationJsonPath)
```

System Property:

```text
-Dmockserver.initializationJsonPath=...
```

Environment Variable:

```text
MOCKSERVER_INITIALIZATION_JSON_PATH=...
```

Property File:

```text
mockserver.initializationJsonPath=...
```

Example:

```text
-Dmockserver.initializationJsonPath="org/mockserver/server/initialize/initializerJson.json"
```

### Expectation initialization OpenAPI file path

The path to the OpenAPI spec file used to initialize expectations in mock-server at startup, if set mock-server will
load this file and create expectations for each operation when it starts.

The file can be a YAML (.yaml, .yml) or JSON (.json) OpenAPI v3 specification. mock-server will generate an expectation
for each operation defined in the spec, with example responses derived from the schema.

To watch multiple files use file globs as documented here: [glob
patterns](#multiple-files-glob-patterns)

Type: string Default: null

Java Code:

```java
ConfigurationProperties.initializationOpenAPIPath(String initializationOpenAPIPath)
```

System Property:

```text
-Dmockserver.initializationOpenAPIPath=...
```

Environment Variable:

```text
MOCKSERVER_INITIALIZATION_OPENAPI_PATH=...
```

Property File:

```text
mockserver.initializationOpenAPIPath=...
```

Example:

```text
-Dmockserver.initializationOpenAPIPath="/config/petstore.yaml"
```

### Watch expectation initialization files

If enabled the initialization JSON file and OpenAPI file will be watched for changes, any changes found will result in
expectations being created, removed or updated by matching against their key.

If two expectations have the same `id`, in one file or in several files, the last one is kept and is matched in the
place of the first one. `mockserver lint` reports each replaced expectation as `DUPLICATE_ID`.

The order of expectations in the file is the order in which they are created if they are new, however, re-ordering
existing expectations does not change the order they are matched against incoming requests.

Type: boolean Default: false

Java Code:

```java
ConfigurationProperties.watchInitializationJson(boolean enable)
```

System Property:

```text
-Dmockserver.watchInitializationJson=...
```

Environment Variable:

```text
MOCKSERVER_WATCH_INITIALIZATION_JSON=...
```

Property File:

```text
mockserver.watchInitializationJson=...
```

Example:

```text
-Dmockserver.watchInitializationJson="false"
```

### Watch expectation initialization files poll period

The interval, in milliseconds, at which a watched initialization JSON / OpenAPI file is polled for changes. Only has an
effect when `watchInitializationJson` is enabled.

Lower it for faster live reloads at the cost of more frequent file reads; raise it to reduce polling overhead. A
non-positive value is treated as 1 millisecond.

Type: long Default: 5000 (5 seconds)

Java Code:

```java
ConfigurationProperties.watchInitializationJsonPollPeriodMillis(long milliseconds)
```

System Property:

```text
-Dmockserver.watchInitializationJsonPollPeriodMillis=...
```

Environment Variable:

```text
MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS=...
```

Property File:

```text
mockserver.watchInitializationJsonPollPeriodMillis=...
```

Example:

```text
-Dmockserver.watchInitializationJsonPollPeriodMillis="1000"
```

### Fail on initialization error

If enabled a failure to load any expectation initializer (a malformed initialization JSON or OpenAPI file, or a broken
initialization class) will fail server startup with an exception, instead of logging a warning and continuing with zero
expectations from that source.

By default (false) a broken initializer is logged once at WARN and mock-server still starts — which can silently leave
you with missing mocks in CI or Kubernetes. Enable this when a half-initialized server is worse than a crash, so the
failure is loud and visible.

An invalid expectation inside an otherwise valid initialization JSON file (for example a statusCode outside 100 to 999)
is skipped with a WARN that names it — its position, id and path — and the rest of the file still loads. With this
setting enabled, any skipped expectation also fails startup.

For slow (but valid) initializers, use the readiness probe at GET /mockserver/ready instead, which returns 503 until
initialization completes and 200 thereafter.

Type: boolean Default: false

Java Code:

```java
ConfigurationProperties.failOnInitializationError(boolean enable)
```

System Property:

```text
-Dmockserver.failOnInitializationError=...
```

Environment Variable:

```text
MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR=...
```

Property File:

```text
mockserver.failOnInitializationError=...
```

Example:

```text
-Dmockserver.failOnInitializationError="true"
```

### Persist expectations as JSON

Enable the persisting of expectations as json, which is updated whenever the expectation state is updated (i.e. add,
clear, expires, etc)

When the persisted file is also the file the expectations are loaded from (initializationJsonPath set to the same path,
or a cloud blob store restoring it), an expectation in it that could not be loaded would disappear the first time
mock-server saves. So before that first save mock-server copies the original file, once, to
<file>.invalid-entries-<timestamp>.bak next to it and logs a WARN naming the copy; fix the expectations there and copy
them back. If the copy cannot be written, mock-server logs an error and does not save over the file, and tries the copy
again on the next save.

Type: boolean Default: false

Java Code:

```java
ConfigurationProperties.persistExpectations(boolean persistExpectations)
```

System Property:

```text
-Dmockserver.persistExpectations=...
```

Environment Variable:

```text
MOCKSERVER_PERSIST_EXPECTATIONS=...
```

Property File:

```text
mockserver.persistExpectations=...
```

Example:

```text
-Dmockserver.persistExpectations="true"
```

### Persisted expectations file path

The file path used to save persisted expectations as json, which is updated whenever the expectation state is updated
(i.e. add, clear, expires, etc)

This setting is startup-only: set it before mock-server starts (system property, environment variable, property file or
`Configuration`). A `PUT /mockserver/configuration` request cannot change it (a different value is ignored and a warning
is logged), so a caller of the control plane cannot redirect where mock-server writes files.

Type: string Default: persistedExpectations.json

Java Code:

```java
ConfigurationProperties.persistedExpectationsPath(String persistedExpectationsPath)
```

System Property:

```text
-Dmockserver.persistedExpectationsPath=...
```

Environment Variable:

```text
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=...
```

Property File:

```text
mockserver.persistedExpectationsPath=...
```

Example:

```text
-Dmockserver.persistedExpectationsPath="org/mockserver/server/initialize/initializerJson.json"
```

### Persist recorded expectations as JSON

Enable the persisting of recorded expectations (proxy traffic) as json, which is updated whenever a new request is
forwarded through the proxy.

The persisted file can be loaded on restart using
[initializationJsonPath](#expectation-initialization-json-file-path) to replay recorded traffic as mock
expectations.

Type: boolean Default: false

Java Code:

```java
ConfigurationProperties.persistRecordedExpectations(boolean enable)
```

System Property:

```text
-Dmockserver.persistRecordedExpectations=...
```

Environment Variable:

```text
MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS=...
```

Property File:

```text
mockserver.persistRecordedExpectations=...
```

Example:

```text
-Dmockserver.persistRecordedExpectations="true"
```

### Persisted recorded expectations file path

The file path used to save persisted recorded expectations as json, which is updated whenever a new request is forwarded
through the proxy.

This setting is startup-only: set it before mock-server starts (system property, environment variable, property file or
`Configuration`). A `PUT /mockserver/configuration` request cannot change it (a different value is ignored and a warning
is logged), so a caller of the control plane cannot redirect where mock-server writes files.

Type: string Default: persistedRecordedExpectations.json

Java Code:

```java
ConfigurationProperties.persistedRecordedExpectationsPath(String persistedRecordedExpectationsPath)
```

System Property:

```text
-Dmockserver.persistedRecordedExpectationsPath=...
```

Environment Variable:

```text
MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH=...
```

Property File:

```text
mockserver.persistedRecordedExpectationsPath=...
```

Example:

```text
-Dmockserver.persistedRecordedExpectationsPath="recordedExpectations.json"
```

### Persist recorded requests to disk (NDJSON)

When enabled, every recorded exchange — both proxied (`FORWARDED_REQUEST` log event) and mocked (`EXPECTATION_RESPONSE`
log event) — is appended to an NDJSON file as it completes — one compact JSON object per line (request + response).
Lines reach the disk in small batches: as soon as mock-server has caught up with recording, before an import from disk
reads the file, and on shutdown. A hard kill loses at most the last few KB of recent lines. The file is opened in append
mode, so it survives process restarts and captures the complete session history even as the in-memory event log window
evicts old entries under a byte budget.

This is the recommended pairing with
[maxEventLogSizeInBytes](configuration.md) for
proxying LLM traffic or any workload with large bodies: disk holds everything durably; memory stays bounded. See
Proxying LLM / Large-Body Traffic Without OOM ([Performance](performance.md)) for the full worked example.

**Note:** disk capture writes the *full* body before any in-memory truncation (`maxLoggedBodyBytes`) is applied, so the
archive is always complete even when the dashboard shows truncated bodies.

Type: boolean Default: false

Java Code:

```java
ConfigurationProperties.persistRecordedRequestsToDisk(boolean enable)
```

```java
Configuration.persistRecordedRequestsToDisk(Boolean enable)
```

System Property:

```text
-Dmockserver.persistRecordedRequestsToDisk=...
```

Environment Variable:

```text
MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK=...
```

Property File:

```text
mockserver.persistRecordedRequestsToDisk=...
```

Example:

```text
-Dmockserver.persistRecordedRequestsToDisk="true"
```

### Persisted recorded requests file path

The file path for the NDJSON archive written when
[persistRecordedRequestsToDisk](#persist-recorded-requests-to-disk-ndjson) is enabled. The file is
opened in append mode on startup, so a fresh session extends the same file. Truncate it between sessions to start
fresh. (MockServer's repository has a `launch-with-llm-capture.sh` script that does this unless `--keep-log` is passed;
this project does not ship it.)

This setting is startup-only: set it before mock-server starts (system property, environment variable, property file or
`Configuration`). A `PUT /mockserver/configuration` request cannot change it (a different value is ignored and a warning
is logged), so a caller of the control plane cannot redirect where mock-server writes files.

Type: string Default: recordedRequests.ndjson

Java Code:

```java
ConfigurationProperties.persistedRecordedRequestsPath(String path)
```

```java
Configuration.persistedRecordedRequestsPath(String path)
```

System Property:

```text
-Dmockserver.persistedRecordedRequestsPath=...
```

Environment Variable:

```text
MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH=...
```

Property File:

```text
mockserver.persistedRecordedRequestsPath=...
```

Example:

```text
-Dmockserver.persistedRecordedRequestsPath="recordedRequests.ndjson"
```

## Verification configuration

### Maximum number of requests to return in verification failure

The maximum number of requests to return in verification failure result, if more expectations are found the failure
result does not list them separately

Type: int Default: 10

Java Code:

```java
ConfigurationProperties.maximumNumberOfRequestToReturnInVerificationFailure(Integer maximumNumberOfRequestToReturnInVerificationFailure)
```

System Property:

```text
-Dmockserver.maximumNumberOfRequestToReturnInVerificationFailure=...
```

Environment Variable:

```text
MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE=...
```

Property File:

```text
mockserver.maximumNumberOfRequestToReturnInVerificationFailure=...
```

Example:

```text
-Dmockserver.maximumNumberOfRequestToReturnInVerificationFailure="20"
```

## Related pages

- [Creating Expectations](creating-expectations.md) — the full reference for the expectations you load at startup:
  request matchers and response, forward, callback, and error actions
- [Persisting Expectations](persisting-expectations.md) — write expectations back out so they survive a restart and can
  be reloaded
- [File Storage](file-storage.md) — manage the files on disk that initializers and persisted expectations read from and
  write to

---

*Derived from MockServer's documentation, [Expectation Initializers](https://www.mock-server.com/mock_server/initializing_expectations.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
