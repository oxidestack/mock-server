# Centralised deployment

Many teams share a single deployment across multiple CI pipelines, test suites, or squads rather than running one
instance per test. This page describes the deployment models available and helps you choose the right one for your
needs.

## Option 1: Single shared instance

### When to use

This is the right choice when you have a small number of teams sharing a stable set of expectations in a shared test
environment, and you can tolerate the server being unavailable during a restart. It has no extra dependencies and zero
operational overhead.

### Architecture

![Centralised single-node deployment: multiple team CI pipelines send traffic through an optional load balancer to one
shared server instance.](../../site/src/assets/upstream/mockserver_centralized_single.png)

One server process (or Kubernetes Deployment with `replicas: 1`) receives all traffic. Expectations, scenario state,
and CRUD entities live in memory on that single node. No state backend needs configuring.

### Setup

Run the Docker image directly:

```bash
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Or on Kubernetes with the Helm chart:

```yaml
replicaCount: 1

app:
  serverPort: "1080"
  logLevel: INFO
```

```bash
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

All configuration properties for log level, TLS, and performance tuning apply exactly as documented in
[Configuration](configuration.md).

### Parallel test isolation

When multiple teams or pipelines share a single instance simultaneously, use a unique session identifier (such as a
UUID) in every expectation's request matcher, for example as a header or cookie value, so expectations from one test
run do not match requests from another. See [Running tests in parallel](running-tests-in-parallel.md).

### Trade-offs

| Concern | Detail |
| --- | --- |
| Availability | Single point of failure. A restart or crash makes the server unavailable to all teams until it comes back up. |
| Scale | The server handles very high throughput from a single node (see [Performance](performance.md)), but there is no horizontal scale path without clustering. |
| State durability | All expectations are lost on restart unless you add filesystem persistence (see [Option 3](#option-3-persistence-only-durability)). |
| Simplicity | Lowest operational overhead: one process, default configuration, no extra dependencies. |

## Option 2: Clustered HA fleet

### When to use

Use this when you need high availability (no single point of failure), horizontal scale beyond a single node, or
zero-downtime rolling updates. Clustering needs `stateBackend=infinispan`, `clusterEnabled=true` and a network between
the nodes that carries the JGroups transport.

### The `-clustered` image variant

> [!WARNING]
> **Not in this server.** MockServer's default image does not include the Infinispan and JGroups libraries, and
> publishes a `clustered-` image variant (`mockserver/mockserver:clustered-9.2.0`) that does; with the default image,
> `MOCKSERVER_STATE_BACKEND=infinispan` fails at start-up with a `ClassNotFoundException`. This server has no
> `clustered-` variant to publish: clustering is built into the one executable, so every image of it can cluster, and
> `stateBackend=infinispan` works with the plain image. See [`docs/divergences.md`](../divergences.md)
> ("`stateBackend=infinispan` with the plain image").

Use the same image for every node:

```bash
docker pull quay.io/oxidestack/mock-server:9.2.0-rc.1
```

### What is clustered

The following state is replicated synchronously across all cluster nodes via JGroups REPL_SYNC:

- Expectations (add, update, delete)
- Scenario state (atomic compare-and-set transitions across nodes)
- CRUD entity stores
- Chaos profiles (HTTP service, TCP, gRPC)

The following state is **node-local** and is NOT clustered:

- **The event log and request verification ring buffer.** By default a `verify()` call (or `MockServerClient.verify()`)
  checks only the node that received that call. In a load-balanced cluster, requests may be spread across nodes, so
  verification must be sent to the specific node that received the request being verified, or verification must be
  performed per node and the results combined in your test logic. **This is the most significant operational
  constraint of the clustered model.** You can instead enable **cluster verify fan-in** (`clusterVerifyFanIn=true`
  plus `clusterVerifyFanInPeers` listing the other nodes' base URLs): the node that receives the call then queries its
  peers for their local records, merges them, and evaluates the verification against the cluster-wide total. This
  covers count-based request verifications (`exactly`/`atLeast`/`atMost`/`between`) and retrieval of recorded
  requests; ordered `verify` sequences, response-aware verification, and the dashboard log view remain node-local. If a
  peer cannot be reached the call fails rather than returning a partial result. If your control plane is authenticated
  (bearer token, JWT, or OIDC), also set `clusterFanInPeerAuthToken` to the credential each node should present to its
  peers (the same value on every node, for example `Bearer <jwt>`); otherwise the cross-node queries are rejected and
  the verify or retrieve fails.

### Architecture

![Centralised clustered deployment: team CI pipelines reach a load balancer that distributes across Node A, B,
and C, which share state via Infinispan (JGroups REPL_SYNC).](../../site/src/assets/upstream/mockserver_centralized_clustered.png)

The replicated store runs **embedded inside each node**: there is no separate data grid to operate. When one node
receives an expectation write, it is replicated synchronously to all other cluster members before the write call
returns. Each node then updates its local matcher cache so it can match incoming requests immediately. The nodes speak
the JGroups and Infinispan wire protocols MockServer's nodes use.

### Configuration properties

| Property | Env var | Default | Description |
| --- | --- | --- | --- |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | Set to `infinispan` to enable the Infinispan backend. Any other value runs in memory. |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | Set to `true` to activate the JGroups transport and REPL_SYNC caches. When `false`, the Infinispan backend runs in LOCAL mode (no replication), which is useful for testing the code path without a multi-node cluster. |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | JGroups cluster identifier. All nodes that should share state must use the same value. |
| `mockserver.clusterTransportConfig` | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | Built-in loopback stack | Path to a JGroups XML transport configuration file, or the name of a built-in stack (`jgroups-kubernetes.xml`). The built-in default is a loopback stack that reaches only nodes in the same process. **For any real multi-node deployment you must supply a TCP stack here.** |

See [Configuration](configuration.md#clustering-configuration) for the full property reference.

### Setup: Docker Compose (two-node example)

Create a JGroups TCP stack file (`jgroups-tcp.xml`). JGroups ships several ready-to-use stacks; the snippet below is
representative only. See the [JGroups documentation](https://jgroups.org/manual5/index.html#protlist) for
production-grade stacks with discovery appropriate for your network.

> [!WARNING]
> **Differs from MockServer.** This server runs the protocols of the two stacks it ships plus `TCPPING`: `TCP`,
> `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`, `SHARED_LOOPBACK_PING`, `MERGE3`, `FD_ALL3`, `VERIFY_SUSPECT2`,
> `pbcast.NAKACK2`, `UNICAST3`, `pbcast.STABLE`, `pbcast.GMS`, `UFC`, `MFC` and `FRAG2`. A stack naming any other
> protocol stops the start with `unsupported protocol <name>`. MockServer's example uses `FD_SOCK`, `FD_ALL`,
> `VERIFY_SUSPECT` and `pbcast.STATE_TRANSFER`; the stack below uses their counterparts in that list and leaves out the
> state transfer, which the nodes do without it. See [`docs/divergences.md`](../divergences.md)
> ("`clusterTransportConfig` naming a JGroups protocol other than ...").

```xml
<config xmlns="urn:org:jgroups">
    <TCP bind_port="7600" />
    <TCPPING initial_hosts="mockserver-a[7600],mockserver-b[7600]" />
    <MERGE3/>
    <FD_ALL3/>
    <VERIFY_SUSPECT2/>
    <pbcast.NAKACK2/>
    <UNICAST3/>
    <pbcast.STABLE/>
    <pbcast.GMS/>
</config>
```

```yaml
services:
  mockserver-a:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    environment:
      MOCKSERVER_STATE_BACKEND: infinispan
      MOCKSERVER_CLUSTER_ENABLED: "true"
      MOCKSERVER_CLUSTER_NAME: shared-cluster
      MOCKSERVER_CLUSTER_TRANSPORT_CONFIG: /config/jgroups-tcp.xml
    volumes:
      - ./jgroups-tcp.xml:/config/jgroups-tcp.xml:ro
    ports:
      - "1080:1080"

  mockserver-b:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    environment:
      MOCKSERVER_STATE_BACKEND: infinispan
      MOCKSERVER_CLUSTER_ENABLED: "true"
      MOCKSERVER_CLUSTER_NAME: shared-cluster
      MOCKSERVER_CLUSTER_TRANSPORT_CONFIG: /config/jgroups-tcp.xml
    volumes:
      - ./jgroups-tcp.xml:/config/jgroups-tcp.xml:ro
    ports:
      - "1081:1080"
```

### Setup: Kubernetes (Helm chart)

The Helm chart has built-in support for clustering via the `clustering.enabled` value. When enabled, the chart
automatically:

1. Sets the `MOCKSERVER_STATE_BACKEND`, `MOCKSERVER_CLUSTER_ENABLED`, `MOCKSERVER_CLUSTER_NAME`, and
   `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` environment variables
2. Creates a **headless Service** for JGroups `DNS_PING` pod discovery
3. Sets the `JGROUPS_DNS_QUERY` environment variable so JGroups discovers all pod IPs automatically
4. Exposes the JGroups TCP port (default 7800) as a container port

You only need to set `clustering.enabled=true` and increase `replicaCount`; the chart's default image can cluster. A
minimal values file:

```yaml
replicaCount: 3

clustering:
  enabled: true
  # clusterName: "mockserver-cluster"   # default
  # transportConfig: "jgroups-kubernetes.xml"  # default — uses DNS_PING
  # jgroupsPort: 7800                   # default
```

```bash
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 \
  -f cluster-values.yaml \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

**How DNS_PING discovery works:** the chart creates a headless Service (ClusterIP: None) with
`publishNotReadyAddresses: true`. JGroups `DNS_PING` queries the headless Service DNS name
(`<release>-headless.<namespace>.svc.cluster.local`) and receives A records for all pod IPs, including pods still
starting up. This allows the cluster to form without additional RBAC or Kubernetes API access.

**Shared TLS Certificate Authority: do this for any multi-replica deployment.** When dynamic CA generation is on,
every pod generates its *own* Certificate Authority, so a client that imported one pod's `mockserver-ca.pem` gets a TLS
trust error, showing up **intermittently** as the load balancer rotates pods, the moment it is routed to a different
pod.

Give every pod **one shared CA** from a Kubernetes Secret (a Secret, never a ConfigMap: it holds a private key) using
the chart's `app.tls` values, which also turn off dynamic CA generation:

```bash
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 \
  -f cluster-values.yaml \
  --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Keep the CA private key out of source control: pass it with `--set-file`, or manage the Secret yourself and reference
it with `app.tls.create=false` and `app.tls.existingSecretName`.

#### Advanced: custom JGroups transport

The built-in `jgroups-kubernetes.xml` transport uses TCP + DNS_PING and works out of the box with the headless Service.
For non-Kubernetes environments or advanced tuning, you can supply a custom JGroups XML via the chart's
`app.config.extraFiles` value:

```yaml
replicaCount: 3

clustering:
  enabled: true
  transportConfig: /config/jgroups-custom.xml

app:
  config:
    enabled: true
    extraFiles:
      jgroups-custom.xml: |
        <config xmlns="urn:org:jgroups">
            <TCP bind_port="7800" />
            <dns.DNS_PING dns_query="my-headless-svc.my-ns.svc.cluster.local" />
            <MERGE3/>
            <FD_ALL3/>
            <VERIFY_SUSPECT2/>
            <pbcast.NAKACK2/>
            <UNICAST3/>
            <pbcast.STABLE/>
            <pbcast.GMS/>
        </config>
```

See the [JGroups documentation](https://jgroups.org/manual5/index.html#protlist) for the full protocol reference. Of
the alternative discovery protocols, `TCPPING` (a static member list) runs here; `KUBE_PING`
([jgroups-kubernetes](https://github.com/jgroups-extras/jgroups-kubernetes), which uses the Kubernetes API) does not.

### Trade-offs and limitations

| Concern | Detail |
| --- | --- |
| Availability | No single point of failure. Losing one node does not affect the rest of the cluster. Nodes can be rolled without downtime when behind a load balancer. |
| Horizontal scale | Requests can be distributed across nodes. Expectations, scenarios, CRUD entities, and chaos profiles are immediately visible on all nodes after any write, and per-expectation `Times` match limits are enforced cluster-wide (a `Times(3)` limit serves exactly 3 total matches across the whole fleet, not 3 per node). |
| Verification | **The event log is node-local by default.** `verify()` checks only the node it is sent to. When a load balancer distributes requests, a request handled by Node A is not visible in Node B's log. Either enable cluster verify fan-in (`clusterVerifyFanIn=true` with `clusterVerifyFanInPeers`) to aggregate count-based verify and retrieve across the fleet, pin verification calls to specific nodes, run verification against all nodes, or use a single-node deployment when cross-node assertion is required. |
| TLS Certificate Authority | **Do not use dynamic CA generation in a cluster.** With it each node generates its *own* Certificate Authority, which is **not** shared between nodes. A client that trusts one node's `mockserver-ca.pem` gets a TLS trust error, appearing **intermittently** as the load balancer rotates pods, when routed to another node. Supply **one shared CA** to every node (`certificateAuthorityCertificate` + `certificateAuthorityPrivateKey`) and set `dynamicallyCreateCertificateAuthorityCertificate=false`. On Kubernetes, mount the CA from a Secret via the chart's `app.tls` values (see the Helm setup above). The server does not warn about this combination at start-up, so check it yourself. |
| Eviction | Eviction from the bounded expectation store is approximate LRU. The node-local matcher cache may briefly contain one extra entry between an eviction event and the next reconcile cycle. |
| JGroups transport | The built-in loopback transport reaches only nodes in the same process. A production cluster requires a TCP JGroups stack configured via `clusterTransportConfig`. |
| Operational complexity | Adds JGroups network configuration and (on Kubernetes) a headless Service for pod discovery. More moving parts than Option 1. |
| CrossProtocol event bus | Scenario event bus registrations (which scenarios fire on which triggers) are node-local. The downstream scenario state changes are clustered, but the trigger registrations themselves are not replicated. |
| Chaos TTL clock skew | TTL-based chaos profile expiry uses the node-local clock. If you advance the clock via `PUT /mockserver/clock` on individual nodes, TTL expiry may differ between nodes. For deterministic cross-node cleanup, use the REST `DELETE` endpoint instead. |

### Monitoring cluster membership

Every node exposes a read-only `GET /mockserver/cluster` control-plane endpoint that reports the node's view of the
cluster: how many members it can see, which member is the coordinator, and which member is itself. Use it from a health
check, dashboard, or operations script to confirm that all nodes have formed the cluster and agree on membership.

```bash
curl -s http://localhost:1080/mockserver/cluster
```

On a clustered node, the response lists every member and flags the coordinator and the local node:

```json
{
  "clustered" : true,
  "nodeId" : "node-a-7f3c",
  "coordinator" : "node-a-7f3c",
  "clusterName" : "shared-cluster",
  "memberCount" : 2,
  "members" : [
    { "id" : "node-a-7f3c", "coordinator" : true,  "local" : true  },
    { "id" : "node-b-91ad", "coordinator" : false, "local" : false }
  ]
}
```

On a single-node deployment (the default in-memory backend, or the Infinispan backend in LOCAL mode), the same endpoint
returns a degenerate response: `"clustered": false` with exactly one member, this node, which is its own coordinator.
This means health checks and tooling can call the endpoint unconditionally, regardless of whether clustering is
enabled.

If metrics are enabled (`metricsEnabled=true`), the live member count is also exported as the Prometheus gauge
`mock_server_cluster_members` (read at scrape time), so you can chart and alert on cluster size from your existing
Prometheus stack. The gauge reads `1` for a single-node deployment. See [Observability](observability.md) for the full
metrics setup.

## Option 3: Persistence-only durability

A middle ground between Options 1 and 2: a single non-clustered node that persists expectations to the filesystem so
they survive a restart. Nothing else is needed, and there is no clustering overhead. This is the right choice when you
want restart durability but do not need HA or horizontal scale.

Enable filesystem persistence:

```bash
docker run --rm \
  -p 1080:1080 \
  -v /var/mockserver:/persistence \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

The image runs as user 65532, so the host directory must be writable by it.

On Kubernetes use the Helm chart's built-in persistence support:

```bash
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 \
  --set app.persistence.enabled=true \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

See [Persisting expectations](persisting-expectations.md) for full details.

**Limitations:** State is still in memory at runtime: all active requests hit one node. The same
single-point-of-failure and no-horizontal-scale constraints as Option 1 apply. If the process crashes mid-write,
persisted expectations may be incomplete until the next successful write cycle.

## Cloud blob storage

### When to use

By default the server reads and writes persisted expectations, recorded proxy traffic, and fixture files on the local
filesystem (`blobStoreType=filesystem`). When several nodes, or several short-lived CI runners, need to share that
durable data **without** a shared POSIX volume (NFS, EFS, Azure Files), the server can store it in a cloud object store
instead. This is useful for centralised fixture libraries, record-and-replay cassettes captured by one job and
replayed by another, and snapshots that must outlive any individual pod.

In MockServer, cloud blob storage is an **opt-in module**: `mockserver-core` ships with no cloud SDK on its class path,
and you add the module for the backend you want. It is orthogonal to the clustering option above: you can use it with
a single node, a persisted single node, or a cluster.

### Choosing a backend module

| `blobStoreType` | Backend | MockServer's Maven module |
| --- | --- | --- |
| `s3` | Amazon S3 (and S3-compatible stores such as MinIO / LocalStack) | `org.mock-server:mockserver-blob-s3` |
| `gcs` | Google Cloud Storage | `org.mock-server:mockserver-blob-gcs` |
| `azure` | Azure Blob Storage | `org.mock-server:mockserver-blob-azure` |

> [!WARNING]
> **Differs from MockServer.** The three stores are built into this server, and there is no class path to add a jar
> to. As with MockServer's image, `blobStoreType` set to `s3`, `gcs` or `azure` stops the start until its module is
> "on the class path"; here that is the property `blobStoreModules`, a comma-separated list of the modules to make
> available (`MOCKSERVER_BLOB_STORE_MODULES=s3`). See
> [Configuration](configuration.md#cloud-blob-store-modules) and [`docs/divergences.md`](../divergences.md) ("Where the
> cloud blob store modules come from").

For MockServer itself you add the relevant dependency (matching your MockServer version) so the cloud SDK is on the
class path:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-blob-s3</artifactId>
    <version>9.2.0</version>
</dependency>
```

### Configuration properties

| Property | Env var | Applies to | Description |
| --- | --- | --- | --- |
| `mockserver.blobStoreType` | `MOCKSERVER_BLOB_STORE_TYPE` | all | Backend selector. Defaults to `filesystem`. Set to `s3`, `gcs`, or `azure` (the matching module must be listed in `blobStoreModules`, otherwise startup fails). |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | s3, gcs | Bucket name. Required for `s3` and `gcs`. |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | s3 | Region for the S3 bucket (e.g. `eu-west-1`). |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | s3, gcs | Endpoint override URL for S3-compatible stores (MinIO, LocalStack) or GCS emulators. Optional. |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | all cloud | Optional key prefix so multiple deployments can share one bucket/container without colliding. |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | s3 | Explicit AWS access key ID. Optional: when empty the default AWS credential chain (environment, profile, instance/IRSA role) is used. |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | s3 | Explicit AWS secret access key. Optional: paired with the access key ID above. |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | gcs | Google Cloud project ID. Optional: when empty it is inferred from Application Default Credentials. |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | azure | Azure Blob Storage container name. Required for `azure`. |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | azure | Azure connection string (account name, key, and endpoint). Required for `azure`. |

All blob-store properties default to an empty string. See [Configuration](configuration.md) for the full reference,
and [Persisting expectations](persisting-expectations.md) for how persisted and recorded expectations map onto the blob store.

### Example: S3 backend

```bash
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_BLOB_STORE_MODULES=s3 \
  -e MOCKSERVER_BLOB_STORE_TYPE=s3 \
  -e MOCKSERVER_BLOB_STORE_BUCKET=my-mockserver-fixtures \
  -e MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
  -e MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

MockServer's own image does not bundle the cloud SDK modules: with it you build an image that adds the relevant
`mockserver-blob-*` jar to the class path, or run the `-no-dependencies` jar with the module (and its transitive cloud
SDK) on the class path. This server's image needs only `MOCKSERVER_BLOB_STORE_MODULES`, as above.

## Choosing an option

| Need | Option 1 Single node | Option 2 Clustered HA | Option 3 Persisted single node |
| --- | --- | --- | --- |
| No extra configuration | Yes | No (JGroups transport) | Yes |
| Survives a single node failure | No | Yes | No |
| Survives a restart without losing expectations | No | Yes (state replicated) | Yes (filesystem persistence) |
| Horizontal scale (multiple nodes behind LB) | No | Yes | No |
| verify() works across all nodes | Yes (one node) | Optional (node-local by default; enable clusterVerifyFanIn) | Yes (one node) |
| Times match limits are global | Yes | Yes (cluster-wide CAS) | Yes |
| Lowest operational complexity | Yes | No | Yes |

## Related pages

- [Configuration](configuration.md): full reference for `stateBackend`, `clusterEnabled`, `clusterName`,
  `clusterTransportConfig`, `blobStoreType`, and all other properties
- [Persisting expectations](persisting-expectations.md): filesystem and cloud blob persistence in detail, including record-and-replay
- [Running tests in parallel](running-tests-in-parallel.md): session-ID isolation when multiple teams share one instance
- [Performance](performance.md): single-node throughput and tuning guidance
- [Helm and Kubernetes](kubernetes.md): Helm chart reference and Kubernetes deployment patterns

---

*Derived from MockServer's documentation, [Centralised Deployment](https://www.mock-server.com/mock_server/centralized_deployment.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
