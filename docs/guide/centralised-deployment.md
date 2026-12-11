# Centralised deployment

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/centralised-deployment.md) · [中文](../i18n/zh/guide/centralised-deployment.md) · [Español](../i18n/es/guide/centralised-deployment.md)
<!-- languages:end -->

When several pipelines, suites or teams share one deployment of the server instead of starting one per test, there
are three ways to run it: one shared server, a cluster of servers sharing their state, or one server that keeps its
expectations on disk. This page describes each, and [Choosing a deployment](#choosing-a-deployment) compares them.
Expectations and recordings can also live in a cloud object store, with any of the three.

## Option 1: Single shared instance

One server, or a Kubernetes Deployment with `replicas: 1`, takes all the traffic, and keeps expectations, scenario state
and CRUD data in its memory. Nothing else is needed. It suits a few teams sharing a stable set of expectations who can
live with the server being away while it restarts.

```mermaid
flowchart LR
    accTitle: Several teams' pipelines share one server, optionally behind a load balancer
    A["Team A pipeline"] --> LB["Load balancer (optional)"]
    B["Team B pipeline"] --> LB
    C["Team C pipeline"] --> LB
    LB --> M["mock-server, state in memory"]
```

```bash nocheck
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

With the Helm chart ([Kubernetes](kubernetes.md)):

```yaml
replicaCount: 1
app:
  serverPort: "1080"
  logLevel: INFO
```

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Suites that share the server at the same time must not answer each other's requests: put an identifier of the run (a
UUID) in every expectation's request matcher, as a header or a cookie, or give each suite a
[namespace](configuration.md#request-header-that-scopes-matching-to-a-namespace-tenant)
([Running tests in parallel](running-tests-in-parallel.md)).

| | |
| --- | --- |
| Availability | one point of failure: while it restarts, every team waits |
| Scale | one server takes a high request rate ([Performance](performance.md)), but grows only by clustering |
| Durability | expectations are lost on restart, unless [persisted](#option-3-persistence-only-durability) |
| Effort | the least: one process, default configuration |

## Option 2: Clustered HA fleet

Several servers behind a load balancer, sharing their state, so that losing one loses nothing, more servers take more
load, and a rolling update has no downtime. Clustering is built into the binary: every image can join a cluster, with
`stateBackend=infinispan`, `clusterEnabled=true` and a network between the servers for the JGroups transport.

```mermaid
flowchart TD
    accTitle: Pipelines reach three clustered servers through a load balancer, and the servers replicate their state
    P["Team pipelines"] --> LB["Load balancer"]
    LB --> A["Server A"]
    LB --> B["Server B"]
    LB --> C["Server C"]
    A <-- "replicated state (JGroups, REPL_SYNC)" --> B
    B <-- "replicated state" --> C
```

### What the servers share

Replicated synchronously to every server before the write returns, so any server can answer at once:

- expectations, as they are added, changed and removed;
- scenario state, with compare-and-set transitions across servers;
- CRUD stores;
- chaos profiles (HTTP service, TCP, gRPC);
- the use counts of limited expectations: `Times.exactly(3)` answers three times across the whole cluster, unless
  [`clusterSharedTimesEnabled`](configuration.md#cluster-shared-times-enabled) is off.

The replicated store runs inside each server; there is no separate data grid to run. The servers speak the JGroups and
Infinispan wire protocols.

Kept by each server for itself:

- **The event log, and so verification.** A `verify` asks only the server that receives it, and behind a load
  balancer the requests it should count may have gone to another. Turn on
  [`clusterVerifyFanIn`](configuration.md#cluster-verify-fan-in) with
  [`clusterVerifyFanInPeers`](configuration.md#cluster-verify-fan-in-peers) set to the other servers' base URLs: the
  server that receives a count verification (`exactly`, `atLeast`, `atMost`, `between`) or a retrieval of recorded
  requests then asks its peers for their records and answers for the whole cluster, failing rather than answering from
  part of the data when a peer cannot be reached. With an authenticated control plane, set
  [`clusterFanInPeerAuthToken`](configuration.md#cluster-fan-in-peer-auth-token) on every server (`Bearer <jwt>`), or
  the peers refuse the queries. Sequence verifications, response verifications and the dashboard's log stay per server.
  Without fan-in, send each verification to the server that took the request, or verify on every server and add up.
- **Scenario triggers.** Which scenarios fire on which events is registered per server; the state changes they cause are
  replicated.
-  **The clock.** A chaos profile's time to live runs on each server's clock; after `PUT /mockserver/clock` on one
  server,
  expiry may differ between servers. Remove profiles with `DELETE` for the same result everywhere.

### Configure a cluster

| Property | Environment variable | Default | Set it to |
| --- | --- | --- | --- |
| [`stateBackend`](configuration.md#state-backend) | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| [`clusterEnabled`](configuration.md#cluster-enabled) | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true`; with `false`, the Infinispan backend runs alone, which tests that path without a cluster |
| [`clusterName`](configuration.md#cluster-name) | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | the same name on every server of one cluster |
| [`clusterTransportConfig`](configuration.md#cluster-transport-config) | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | a loopback stack for one process | a JGroups XML file with a TCP transport, or the built-in `jgroups-kubernetes.xml`; required for servers on a network |

The JGroups protocols the server runs are `TCP`, `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`, `SHARED_LOOPBACK_PING`,
`MERGE3`, `FD_ALL3`, `VERIFY_SUSPECT2`, `pbcast.NAKACK2`, `UNICAST3`, `pbcast.STABLE`, `pbcast.GMS`, `UFC`, `MFC` and
`FRAG2`; a stack naming another protocol stops the start with `unsupported protocol <name>`. `KUBE_PING`, which asks the
Kubernetes API, is not among them; `TCPPING` (a fixed member list) and `dns.DNS_PING` are. The
[JGroups manual](https://jgroups.org/manual5/index.html#protlist) describes each protocol.

### Docker Compose, two servers

A TCP stack with a fixed member list, `jgroups-tcp.xml`:

```xml
<config xmlns="urn:org:jgroups">
    <TCP bind_port="7600" />
    <TCPPING initial_hosts="inventory-mock-a[7600],inventory-mock-b[7600]" />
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
x-cluster: &cluster
  image: quay.io/oxidestack/mock-server:9.2.1
  environment:
    MOCKSERVER_STATE_BACKEND: infinispan
    MOCKSERVER_CLUSTER_ENABLED: "true"
    MOCKSERVER_CLUSTER_NAME: inventory-mocks
    MOCKSERVER_CLUSTER_TRANSPORT_CONFIG: /config/jgroups-tcp.xml
  volumes:
    - ./jgroups-tcp.xml:/config/jgroups-tcp.xml:ro

services:
  inventory-mock-a:
    <<: *cluster
    ports: ["1080:1080"]
  inventory-mock-b:
    <<: *cluster
    ports: ["1081:1080"]
```

### Kubernetes with the Helm chart

`clustering.enabled=true` and more than one replica is all the chart needs. It then sets the four variables above, adds
a headless Service for discovery, sets `JGROUPS_DNS_QUERY` to it, and opens the JGroups port (7800) on each pod:

```yaml
replicaCount: 3
clustering:
  enabled: true
  # clusterName: "mockserver-cluster"
  # transportConfig: "jgroups-kubernetes.xml"   # TCP and DNS_PING
  # jgroupsPort: 7800
```

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

The headless Service has no cluster IP and publishes pods that are not ready yet; `DNS_PING` looks up
`<release>-headless.<namespace>.svc.cluster.local` and gets every pod's address, so the cluster forms with no RBAC and
no
access to the Kubernetes API. For another discovery or more tuning, give the chart a JGroups file of your own through
`app.config.extraFiles`:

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
            <dns.DNS_PING dns_query="inventory-mock-headless.mock-server.svc.cluster.local" />
            <MERGE3/>
            <FD_ALL3/>
            <VERIFY_SUSPECT2/>
            <pbcast.NAKACK2/>
            <UNICAST3/>
            <pbcast.STABLE/>
            <pbcast.GMS/>
        </config>
```

### Give every server the same CA

> [!WARNING]
>  With
> [`dynamicallyCreateCertificateAuthorityCertificate`](configuration.md#dynamically-create-inbound-certificate-authority-x509)
>  each server makes a CA of its own, so a client that trusts one server's `mockserver-ca.pem` fails TLS, now and then,
> as
> the load balancer sends it to another. The server does not warn about this: give every server one CA instead.

On Kubernetes, put the CA in a Secret (never a ConfigMap: it holds a private key) through the chart's `app.tls` values,
which also turn dynamic generation off:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Keep the key out of source control: pass it with `--set-file`, or create the Secret yourself and name it with
`app.tls.create=false` and `app.tls.existingSecretName`. Elsewhere, set
[`certificateAuthorityCertificate`](configuration.md#fixed-inbound-certificate-authority-x509-certificate-chain) and
[`certificateAuthorityPrivateKey`](configuration.md#fixed-inbound-certificate-authority-private-key) on every server.

### Check the membership

`GET /mockserver/cluster` gives a server's view of the cluster: how many members it sees, which is the coordinator and
which is itself. Call it from a health check or a script to see that every server has joined and they agree. A server
that is not clustered answers too, with `"clustered": false` and itself as the only member, so tools can call it
whatever the deployment:

```bash
curl -s http://localhost:1080/mockserver/cluster
```

```text
{
  "clustered" : false,
  "nodeId" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
  "coordinator" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
  "memberCount" : 1,
  "members" : [ {
    "id" : "f4a59308-aaa0-42f1-b08e-bbae63e4cfd9",
    "coordinator" : true,
    "local" : true
  } ]
}
```

A clustered server answers `"clustered": true` with its `clusterName` and one entry per member. With metrics on, the
gauge `mock_server_cluster_members` carries the count for charts and alerts ([Observability](observability.md#cluster)).

### What to watch for

| | |
| --- | --- |
| Availability | no single point of failure; servers can be rolled one by one behind a load balancer |
| Verification | per server unless fan-in is on ([above](#what-the-servers-share)) |
| Certificates | one CA for all servers ([above](#give-every-server-the-same-ca)) |
| Eviction | the bounded expectation store evicts by approximate least-recent use; a server's matcher cache may hold one extra entry until it next reconciles |
| Transport | the default loopback stack reaches only servers in the same process; a real cluster needs a TCP stack |
| Effort | JGroups networking and, on Kubernetes, a headless Service: more parts than one server |

## Option 3: Persistence-only durability

One server, not clustered, that writes its expectations to disk and reads them back at start, so a restart loses
nothing. No cluster, no other dependency.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -v /var/mock-server:/persistence \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

The image runs as user 65532: the host directory must be writable by it. With the chart, `app.persistence.enabled=true`
does the same:

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 --set app.persistence.enabled=true \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

Everything still runs on one server, with Option 1's single point of failure and no scaling out, and a crash during a
write can leave the file short of the latest change until the next write. [Persisting
expectations](persisting-expectations.md) has the details.

## Cloud blob storage

Persisted expectations, recorded traffic and fixture files go to the local disk by default
([`blobStoreType`](configuration.md#blob-store-type) `filesystem`). When several servers, or short-lived CI runners,
must share them without a shared volume (NFS, EFS, Azure Files), they can go to an object store instead: a shared
library of fixtures, cassettes recorded by one job and replayed by another, snapshots that outlive any pod. It works
with
any of the three options.

| `blobStoreType` | Store | Needs |
| --- | --- | --- |
| `s3` | Amazon S3, and S3-compatible stores such as MinIO and LocalStack | `blobStoreBucket`; `blobStoreRegion`, `blobStoreEndpoint`, `blobStoreAccessKeyId` and `blobStoreSecretAccessKey` optional |
| `gcs` | Google Cloud Storage | `blobStoreBucket`; `blobStoreProjectId` and `blobStoreEndpoint` optional |
| `azure` | Azure Blob Storage | `blobStoreContainer` and `blobStoreConnectionString` |

The three stores are built into the binary, and one is available once
[`blobStoreModules`](configuration.md#cloud-blob-store-modules)
lists it; otherwise a cloud `blobStoreType` stops the start. `blobStoreKeyPrefix` lets deployments share a bucket.
Without explicit keys, S3 uses the default AWS credential chain (environment, profile, instance or IRSA role) and GCS
Application Default Credentials. [Cloud blob store configuration](configuration.md#cloud-blob-store-configuration) has
every property, and [Persisting expectations](persisting-expectations.md) how persisted and recorded expectations are
stored.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_BLOB_STORE_MODULES=s3 \
  -e MOCKSERVER_BLOB_STORE_TYPE=s3 \
  -e MOCKSERVER_BLOB_STORE_BUCKET=inventory-fixtures \
  -e MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
  -e MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
  quay.io/oxidestack/mock-server:9.2.1
```

## Choosing a deployment

| | Option 1, one server | Option 2, cluster | Option 3, one persisted server |
| --- | --- | --- | --- |
| Needs no extra configuration | yes | no: a JGroups transport | yes |
| Survives losing a server | no | yes | no |
| Keeps expectations through a restart | no | yes, replicated | yes, on disk |
| Scales out behind a load balancer | no | yes | no |
| `verify` sees every request | yes | with `clusterVerifyFanIn` | yes |
| `Times` limits are global | yes | yes, by compare-and-set | yes |
| Least effort | yes | no | yes |

[Kubernetes](kubernetes.md) is the chart's reference; [Performance](performance.md) has a single server's throughput.
