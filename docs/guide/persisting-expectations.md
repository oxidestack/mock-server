# Persisting expectations

In mock-server expectations are only held in memory by default. However, it is possible to persist expectations to the
local file system to ensure that they survive a restart of mock-server.

1. [persistExpectations](configuration.md)
   configuration property needs to be set to **true**
2. the file path used to persist expectations can be configured using the
   [persistedExpectationsPath](configuration.md)
   configuration property
3. expectations should be initialised automatically using the
   [initializationJsonPath](configuration.md)
   configuration property

To ensure that the persisted expectations are loaded the next time mock-server starts the
[initializationJsonPath](configuration.md) and
[persistedExpectationsPath](configuration.md)
should match and the
[persistExpectations](configuration.md)
should be set to **true** as follows:

```bash
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=mockserverInitialization.json \
MOCKSERVER_INITIALIZATION_JSON_PATH=mockserverInitialization.json \
mock-server -serverPort 1080,1081 -logLevel INFO
```

or

```bash
mock-server \
-Dmockserver.persistExpectations=true \
-Dmockserver.persistedExpectationsPath=mockserverInitialization.json \
-Dmockserver.initializationJsonPath=mockserverInitialization.json \
-serverPort 1080,1081 -logLevel INFO
```

## Persisting recorded proxy expectations

When mock-server acts as a proxy, all forwarded requests are automatically recorded as expectations. These recorded
expectations can be persisted to a file that is updated each time a new request is forwarded. This enables a
record-and-replay workflow where traffic is captured from a real system and then replayed as mock expectations.

1. [persistRecordedExpectations](configuration.md)
   configuration property needs to be set to **true**
2. the file path used to persist recorded expectations can be configured using the
   [persistedRecordedExpectationsPath](configuration.md)
   configuration property (default: **persistedRecordedExpectations.json**)
3. to replay recorded expectations on restart, set
   [initializationJsonPath](configuration.md) to
   the same file path

```bash
MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH=recordedExpectations.json \
MOCKSERVER_INITIALIZATION_JSON_PATH=recordedExpectations.json \
mock-server -serverPort 1080,1081 -logLevel INFO
```

or

```bash
mock-server \
-Dmockserver.persistRecordedExpectations=true \
-Dmockserver.persistedRecordedExpectationsPath=recordedExpectations.json \
-Dmockserver.initializationJsonPath=recordedExpectations.json \
-serverPort 1080,1081 -logLevel INFO
```

This is separate from the
[persistExpectations](configuration.md)
property which persists manually-created expectations. Both can be enabled simultaneously with different file paths.

## Kubernetes persistence

On Kubernetes, pods are ephemeral — any files written inside the container are lost when the pod restarts. To persist
expectations across pod restarts, this project's Helm chart, `charts/mock-server`, supports PersistentVolumeClaims
([Helm and Kubernetes](kubernetes.md#persistent-storage)), with the values MockServer's chart names them by.

The simplest way to enable persistence on Kubernetes is:

```sh
helm upgrade --install --namespace mock-server \
  --set app.persistence.enabled=true \
  mock-server charts/mock-server
```

This creates a PersistentVolumeClaim and automatically configures mock-server to persist and reload expectations from
it. No additional configuration is needed.

For clustered deployments on Kubernetes, use a ReadWriteMany PVC backed by a shared filesystem (e.g. NFS, [AWS
EFS](https://aws.amazon.com/efs/), or [Azure Files](https://docs.microsoft.com/en-us/azure/storage/files/)). See the
chart's [persistent storage documentation](kubernetes.md#persistent-storage) for full details and examples.

## Cloud blob storage

By default mock-server reads and writes persisted expectations, recorded proxy traffic, and fixture files on the local
filesystem (`blobStoreType=filesystem`). When several nodes — or several short-lived CI runners — need durable, shared
storage of this data **without** a shared POSIX volume (NFS / EFS / Azure Files), mock-server can store it in a cloud
object store instead.

Cloud blob storage is an **opt-in module**: `mockserver-core` ships with no cloud SDK on its classpath, so there is no
dependency cost unless you use it. Add the module for the backend you want and set `blobStoreType` to its name — the
backend registers itself automatically at startup.

> [!WARNING]
> **Differs from MockServer.** The three stores are built into this server, and there is no class path to add a
> module's jar to. List the stores you use in the mock-server property `blobStoreModules`
> (`MOCKSERVER_BLOB_STORE_MODULES`, a comma-separated list of `s3`, `gcs` and `azure`) where you would add the jar;
> without it, `blobStoreType=s3` stops the start as it does on MockServer without the module. The Azure store signs an
> account SAS from the connection string's key. See [the divergences](../divergences.md) ("Where the cloud blob store
> modules come from").

| `blobStoreType` | Backend | Maven module | `blobStoreModules` here |
| --- | --- | --- | --- |
| `s3` | Amazon S3 (and S3-compatible stores such as MinIO / LocalStack) | `org.mock-server:mockserver-blob-s3` | `s3` |
| `gcs` | Google Cloud Storage | `org.mock-server:mockserver-blob-gcs` | `gcs` |
| `azure` | Azure Blob Storage | `org.mock-server:mockserver-blob-azure` | `azure` |

The key required properties per backend are:

- **S3** (`blobStoreType=s3`): `blobStoreBucket` and `blobStoreRegion`. Credentials default to the standard AWS
  credential chain (environment, profile, instance/IRSA role); override explicitly with `blobStoreAccessKeyId` /
  `blobStoreSecretAccessKey`. Use `blobStoreEndpoint` to target an S3-compatible store such as MinIO or LocalStack.
- **GCS** (`blobStoreType=gcs`): `blobStoreBucket`. Credentials default to Application Default Credentials; set
  `blobStoreProjectId` to override the inferred project.
- **Azure** (`blobStoreType=azure`): `blobStoreContainer` and `blobStoreConnectionString` (the connection string carries
  the account name, key, and endpoint).

An optional `blobStoreKeyPrefix` applies to all cloud backends so multiple deployments can share one bucket or container
without colliding.

The full set of accepted `blobStoreType` values is `filesystem` (the default), `s3`, `gcs`, `azure`, and `memory`. The
`memory` backend keeps blobs in process only — useful for tests or ephemeral runs where you want the persistence code
path exercised without writing to disk or a cloud store.

Example (S3) running the server — on MockServer you must use an image with the relevant `mockserver-blob-*` module
(and its cloud SDK) on the classpath; here `MOCKSERVER_BLOB_STORE_MODULES=s3` takes its place:

```bash
MOCKSERVER_BLOB_STORE_TYPE=s3 \
MOCKSERVER_BLOB_STORE_BUCKET=my-mockserver-fixtures \
MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_BLOB_STORE_MODULES=s3 \
mock-server -serverPort 1080 -logLevel INFO
```

When a cloud blob store is configured, persisted expectations are **restored automatically the next time mock-server
starts**. Unlike the local filesystem, you do **not** need to also set
[initializationJsonPath](configuration.md) to
match
[persistedExpectationsPath](configuration.md)
— that mechanism reads the local disk, which a cloud bucket does not populate, so mock-server reads the persisted
document straight from the blob store instead.

The new instance finds the saved document only when **all three** of the following match the instance that wrote it:

- the same bucket or container;
- the same `blobStoreKeyPrefix`; and
- the same **file name** in
  [persistedExpectationsPath](configuration.md).

Only the file name is used as the object name — the directory part of `persistedExpectationsPath` is a local detail and
is not included, so two instances can use different local directories (or different containers) and still share the same
saved expectations. With the default `persistedExpectations.json` and a `blobStoreKeyPrefix` of `ci-shared/`, the object
is stored as `ci-shared/persistedExpectations.json`. If you point two deployments that must NOT share state at the same
bucket, give each its own `blobStoreKeyPrefix` (or its own file name). If nothing is found, mock-server logs the name it
looked for at `INFO` so you can compare it against what is in the bucket.

**Upgrading from an earlier version:** the object name has changed. Earlier versions named the object after the **full
local path** of `persistedExpectationsPath` (something like `ci-shared/var/folders/T/persistedExpectations.json`); only
the file name is used now (`ci-shared/persistedExpectations.json`). This affects every cloud deployment, whatever your
`blobStoreKeyPrefix` is, so **expectations saved by an earlier version are not restored after you upgrade** —
mock-server starts with no expectations, logs the name it looked for at `INFO`, and the next change to your expectations
saves a new object under the new name, leaving the old one behind in the bucket.

If you need to keep what you already have, list the bucket to find the old name and rename the object once, before
starting the new version:

```bash
aws s3 ls --recursive s3://my-mockserver-fixtures/ci-shared/

aws s3 mv s3://my-mockserver-fixtures/<old name from the listing> \
          s3://my-mockserver-fixtures/ci-shared/persistedExpectations.json
```

Otherwise no action is needed — let mock-server start empty and re-create the object the next time your expectations
change. The equivalent rename works for Google Cloud Storage (`gsutil mv`) and Azure Blob Storage (`az storage blob
copy`, then delete the old blob).

The startup read is time-limited by `blobStoreRestoreTimeoutSeconds` (default `10` seconds), because it happens before
mock-server starts listening. If the blob store is unreachable, mock-server logs a warning at that point and starts
anyway with no restored expectations, rather than hanging for the cloud SDK's own much longer retry budget and failing
your readiness probe. Set it to `0` to skip the restore altogether.

See [Configuration Properties](configuration.md) for the full property list with defaults, and Centralised Deployment →
Cloud Blob Storage ([Centralised deployment](centralised-deployment.md)) for using a blob store across a shared or clustered deployment.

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
- configure identical [expectation
  initialiser](initializing-expectations.md#expectation-initializer-json) and
  expectation persistence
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
patterns](initializing-expectations.md#multiple-files-glob-patterns)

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

- [Initializing Expectations](initializing-expectations.md) — reload persisted expectations automatically when
  mock-server starts
- [File Storage](file-storage.md) — the in-memory file store REST API (`PUT /mockserver/files/...`) for uploading and
  retrieving named fixture files at runtime — distinct from on-disk expectation persistence
- [Creating Expectations](creating-expectations.md) — the structure of the expectations being persisted: request
  matchers and response, forward, callback, and error actions

---

*Derived from MockServer's documentation, [Persisting Expectations](https://www.mock-server.com/mock_server/persisting_expectations.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
