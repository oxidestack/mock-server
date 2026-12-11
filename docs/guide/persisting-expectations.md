# Persisting expectations

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/persisting-expectations.md) · [中文](../i18n/zh/guide/persisting-expectations.md) · [Español](../i18n/es/guide/persisting-expectations.md)
<!-- languages:end -->

The server keeps its expectations in memory, so a restart starts it empty. That suits a test suite, which sets up what
it needs each time. A server that runs for longer, as the shared mock of a development environment or a demo, should
keep what people set up on it: then it writes its expectations to a file whenever they change, and reads them back
when it starts.

```mermaid
sequenceDiagram
    accTitle: Expectations survive a restart through a file
    accDescr: Each change to the expectations rewrites the file; at the next start the server creates the expectations from it.
    participant U as You
    participant M as mock-server
    participant F as expectations.json
    U->>M: PUT /mockserver/expectation
    M->>F: write every active expectation
    M-->>U: 201 Created
    Note over M: the server stops and starts again
    F->>M: read at start-up
    U->>M: GET /inventory/42
    M-->>U: 200, from the restored expectation
```

The examples on this page keep the mock of an inventory service that a front-end team develops against. It answers
for item 42, and should still do so after the server is restarted for an upgrade.

## Keep expectations across restarts

Give the server one file for both jobs: `--persist` writes the expectations to it, `--init` creates them from it at
start-up.

```sh
mock-server run -p 1080 --persist expectations.json --init expectations.json
```

With the image, put the file on a volume the image's user (`65532`) can write, and name it in the environment:

```sh
docker run --rm -p 1080:1080 -v "$PWD/mocks:/mocks" \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/mocks/expectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/expectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

`--persist` alone writes the file but does not read it back: without `--init` naming the same file, the next start is
empty.

Now set up item 42, as on any server. It may be used twice:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 }
}'
```

The server has written it to the file at once, in the format of the REST API, with the defaults filled in:

```text
[ {
  "httpRequest" : {
    "method" : "GET",
    "path" : "/inventory/42"
  },
  "httpResponse" : {
    "body" : "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "id" : "stock-42",
  "priority" : 0,
  "timeToLive" : {
    "unlimited" : true
  },
  "times" : {
    "remainingTimes" : 2
  }
} ]
```

The file follows every change of the active expectations: one created, updated or cleared, one used (its remaining
times count down), one expired, and a reset, which leaves `[]`. After a request for item 42 the file says
`"remainingTimes" : 1`; restart the server, and item 42 is answered once more, then no longer.

Since the file is ordinary expectation JSON, you can also write it by hand, keep it in version control, and start any
server from it ([Initializing expectations](initializing-expectations.md)).

### An expectation the server cannot load

When the server starts from the file it also writes to, an expectation it cannot load (an invalid status code, a
matcher it cannot read) would vanish at the first save. So before that save the server copies the file once to
`expectations.json.invalid-entries-<timestamp>.bak` beside it, and logs a warning naming the copy: repair the
expectations there and copy them back. If the copy cannot be written, the server logs an error and does not save over
the file; it tries again at the next save.

To stop the start instead, set `failOnInitializationError` to `true`: any expectation the server cannot load then fails
the start-up ([Configuration](configuration.md)).

## Keep what a proxy records

When the server [forwards or proxies](proxy.md) requests to a real service, it records each exchange as an
expectation that would answer the same request the same way ([Record and replay](record-and-replay.md)). With
`persistRecordedExpectations` on, it writes these to a file of their own as each request is forwarded. Start a later
server with that file as `initializationJsonPath`, and it answers from the recording without the real service:

```sh
mock-server run -p 1080 --proxy-to inventory.example.com:443 \
  -Dmockserver.persistRecordedExpectations=true \
  -Dmockserver.persistedRecordedExpectationsPath=recorded.json
# later, without the real service
mock-server run -p 1080 --init recorded.json
```

This file is separate from the one `--persist` writes; both can be on at once, with different paths.

For an archive of the traffic itself rather than expectations, `persistRecordedRequestsToDisk` appends every exchange
the server records, forwarded and mocked, to an NDJSON file (`recordedRequests.ndjson` by default), one compact JSON
object with the request and the response per line. The file is opened for appending, so it grows across restarts until
you truncate it. Lines are written in small batches, and a hard kill can lose the last few kilobytes. The bodies are
written in full, before `maxLoggedBodyBytes` shortens them in memory, so the archive keeps everything while
`maxEventLogSizeInBytes` keeps the server's memory small ([Performance](performance.md)).

## On Kubernetes

A pod's own files are gone when it restarts. The Helm chart puts the file on a PersistentVolumeClaim and sets the three
properties for you:

```sh
helm upgrade --install mock-server charts/mock-server \
  --set app.persistence.enabled=true
```

The chart creates the claim (256 MiB, `ReadWriteOnce`, mounted at `/persistence`) unless `existingClaimName` names one
of yours. Several replicas need a `ReadWriteMany` claim on a shared filesystem, such as NFS, Amazon EFS or Azure Files
([Helm and Kubernetes](kubernetes.md)).

## In a cloud bucket

Instead of the local disk, the server can keep the persisted expectations, the recorded traffic and fixture files in
an object store: useful for several short-lived CI runners or nodes that share no volume. Choose the store with
`blobStoreType`, and list the stores you use in `blobStoreModules`; a store not listed stops the start.

| `blobStoreType` | Store | Needs |
| --- | --- | --- |
| `filesystem` | the local disk (the default) | |
| `s3` | Amazon S3, or an S3-compatible store such as MinIO or LocalStack | `blobStoreBucket`, `blobStoreRegion`; `blobStoreEndpoint` for a compatible store |
| `gcs` | Google Cloud Storage | `blobStoreBucket`; `blobStoreProjectId` to override the project |
| `azure` | Azure Blob Storage | `blobStoreContainer`, `blobStoreConnectionString` |
| `memory` | the server's memory: the persistence code runs, nothing is stored | |

S3 credentials come from the standard AWS chain (environment, profile, instance or IRSA role) unless
`blobStoreAccessKeyId` and `blobStoreSecretAccessKey` give them; GCS uses Application Default Credentials; the Azure
connection string carries the account, its key and the endpoint, from which the server signs an account SAS.
`blobStoreKeyPrefix` puts every object under a prefix, so that several deployments can share a bucket.

```sh
MOCKSERVER_BLOB_STORE_MODULES=s3 \
MOCKSERVER_BLOB_STORE_TYPE=s3 \
MOCKSERVER_BLOB_STORE_BUCKET=team-mocks \
MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
mock-server run -p 1080
```

With a cloud store, the server restores the persisted expectations from it at start-up by itself: `--init` is not
needed, since it reads the local disk. The object is named by the prefix and the **file name** of
`persistedExpectationsPath`, without its directories: with the default `persistedExpectations.json` and the prefix
above it is `ci-shared/persistedExpectations.json`. A new server finds the expectations when its bucket, prefix and
file name are those of the server that wrote them; give deployments that must not share expectations their own prefix.
When nothing is found, the server logs at `INFO` the name it looked for.

An object written under the full local path (such as `ci-shared/var/folders/T/persistedExpectations.json`) is not
found under that name; rename it once before the start, for example with `aws s3 mv`, `gsutil mv`, or `az storage blob
copy` and a delete.

The restore happens before the server listens, and waits at most `blobStoreRestoreTimeoutSeconds` (10 by default). If
the store cannot be reached in that time, the server logs a warning and starts without the expectations, so that a
readiness probe does not fail; `0` skips the restore.

## Share expectations between several servers

Several servers can serve one set of expectations, for availability or for a rolling update. There are two ways; the
full set-up, with Docker Compose and the Helm chart, is on [Centralised deployment](centralised-deployment.md).

```mermaid
flowchart TD
    accTitle: Two ways for servers to share expectations
    accDescr: Clustered nodes replicate their state to each other directly; file-sharing nodes write and re-read one file on a shared volume.
    C1[cluster node 1] -->|replicates each change| C2[cluster node 2]
    C2 -->|replicates each change| C1
    S1[file node 1] -->|writes and re-reads| F[(expectations.json on a shared volume)]
    S2[file node 2] -->|writes and re-reads| F
```

**A cluster** replicates the state between the nodes as it changes: expectations, scenario states, the CRUD stores and
chaos profiles are on every node as soon as one node has written them, and a limited number of `times` is counted
across the cluster. Clustering is part of every binary and image; turn it on with the same three properties on every
node:

| Property | Default | Set to |
| --- | --- | --- |
| `stateBackend` | `memory` | `infinispan` |
| `clusterEnabled` | `false` | `true` |
| `clusterName` | `mockserver-cluster` | one name for all the nodes that share |

Recorded requests stay on the node that received them, so a verification sees only that node's requests. To verify
across the cluster, set `clusterVerifyFanIn=true` and list the other nodes in `clusterVerifyFanInPeers`
(`http://mock-server-1:1080,http://mock-server-2:1080`): a count verification and a retrieve of recorded requests then
ask the peers too. Sequences and the dashboard's live traffic stay per node. With the control plane behind
credentials, give the nodes `clusterFanInPeerAuthToken`, the same on each, to present to their peers.

**A shared file** needs no connection between the servers. Each one persists to the same file on a volume they all
write (one host, NFS, Amazon EFS, Azure Files), starts from it, and watches it for the others' changes, each on its own
port when they share a host:

```sh
mock-server run -p 1080 --persist /shared/expectations.json --init /shared/expectations.json --watch
```

A change reaches the other servers when they next read the file (`--watch` looks every 5 seconds,
`watchInitializationJsonPollPeriodMillis`), so this suits a few servers and settings that change rarely.

## Reference

Every property is set as `-Dmockserver.<name>=…`, as `MOCKSERVER_<NAME>` in the environment (`persistExpectations` is
`MOCKSERVER_PERSIST_EXPECTATIONS`), or in a property file ([Configuration](configuration.md)). The file paths can only
be set before the start: a `PUT /mockserver/configuration` that changes one is ignored with a warning.

| Property | Default | What it does |
| --- | --- | --- |
| `persistExpectations` | `false` | write the active expectations to a file whenever they change (`--persist`) |
| `persistedExpectationsPath` | `persistedExpectations.json` | that file (`--persist <file>`) |
| `initializationJsonPath` | none | create expectations from this JSON file, or files matching a glob, at start-up (`--init`) |
| `initializationOpenAPIPath` | none | create expectations from an OpenAPI specification at start-up (`--openapi`) |
| `initializationClass` | none | an initializer a [callback plugin](../callback-plugins.md) provides; without one the server warns that the setting has no effect |
| `watchInitializationJson` | `false` | re-read the initialization files when they change (`--watch`); an expectation with the same `id` is updated in place |
| `watchInitializationJsonPollPeriodMillis` | `5000` | how often watched files are checked |
| `failOnInitializationError` | `false` | fail the start when an initializer cannot be loaded, or an expectation in it is skipped |
| `persistRecordedExpectations` | `false` | write the expectations recorded from forwarded requests to a file |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | that file |
| `persistRecordedRequestsToDisk` | `false` | append every recorded exchange to an NDJSON file |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | that file |
| `blobStoreType`, `blobStoreModules` and the `blobStore…` settings | `filesystem` | [In a cloud bucket](#in-a-cloud-bucket) |
| `stateBackend`, `clusterEnabled`, `clusterName`, `clusterVerifyFanIn…` | `memory`, `false` | [Share expectations between several servers](#share-expectations-between-several-servers) |

An initialization file that cannot be read is logged once as a warning and the server starts without it; an invalid
expectation inside a readable file is skipped with a warning naming its position, id and path, and the rest load.
While a slow initializer runs, `GET /mockserver/ready` answers `503`, and `200` once it is done.
