# Helm and Kubernetes

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/kubernetes.md) · [中文](../i18n/zh/guide/kubernetes.md) · [Español](../i18n/es/guide/kubernetes.md)
<!-- languages:end -->

The chart `charts/mock-server` runs mock-server in a Kubernetes cluster, as a mock for the services a team tests
against or as a proxy in front of real ones. This page installs it, configures it, gives it files, storage and a
certificate authority, and reaches the server from inside and outside the cluster.

It needs Kubernetes 1.30 or later (`kubeVersion` in `Chart.yaml`) and Helm 3.8 or later, for OCI charts.

```mermaid
flowchart TD
    accTitle: What the chart creates in the release's namespace
    S[Service mock-server, port 1080] --> P[Pods of the Deployment mock-server]
    C[ConfigMap mounted at /config] --> P
    V[PersistentVolumeClaim at /persistence, optional] --> P
    T[Secret with the CA at /tls, optional] --> P
    B[PodDisruptionBudget] -.-> P
```

## Install the chart

The chart is published with each release, at the release's version, as an OCI artifact on quay.io. It is public, so
no login and no `helm repo add` is needed:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.2 \
  --namespace mock-server --create-namespace
```

The server then runs in the namespace `mock-server`, with the defaults of the chart's
[`values.yaml`](../../charts/mock-server/values.yaml), at `mock-server.mock-server.svc.cluster.local:1080` for every
namespace the network lets reach it. Wait for it and test it:

```sh
kubectl -n mock-server rollout status deployment mock-server
helm test -n mock-server mock-server
```

`helm test` creates an expectation through the release's Service, asks for it, and fails unless the answer comes back.
The server's logs, whose first lines list the environment and command line it started with:

```sh
kubectl -n mock-server logs --tail=100 -l app.kubernetes.io/instance=mock-server
```

To remove the release:

```sh
helm uninstall -n mock-server mock-server
```

### Other sources of the chart

| From | Command |
| --- | --- |
| the ghcr.io mirror (same digest and signature) | `helm upgrade --install mock-server oci://ghcr.io/oxidestack/charts/mock-server --version 9.2.2` |
| the package on the [GitHub release](https://github.com/oxidestack/mock-server/releases), `mock-server-<version>.tgz`, with its signature and provenance | `helm upgrade --install mock-server ./mock-server-9.2.2.tgz` |
| a clone of this repository | `helm upgrade --install mock-server charts/mock-server` |

`helm show chart oci://quay.io/oxidestack/charts/mock-server --version 9.2.2` shows a version's metadata, and
[quay.io](https://quay.io/repository/oxidestack/charts/mock-server) lists every version. To keep a copy in a private
registry (Harbor, Artifactory, ECR, GAR, ACR):

```sh
helm pull oci://quay.io/oxidestack/charts/mock-server --version 9.2.2
helm push mock-server-9.2.2.tgz oci://<your registry>/<namespace>
```

There is no HTTP chart repository of this chart.

### Verifying the chart signature

The chart is signed with [cosign](https://docs.sigstore.dev/cosign/overview/), keyless, by the release workflow, as the
image is ([Installation](installation.md#verifying-an-image)):

```sh
cosign verify quay.io/oxidestack/charts/mock-server:9.2.2 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.2 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

A good signature is printed, and `cosign` exits with `0`.

## Configure the server

Set values with `--set`, or in a values file with `-f`. To make the server a proxy that forwards every unmatched
request to a payment provider's sandbox:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.2 \
  --namespace mock-server --set app.proxyRemoteHost=sandbox.example.com --set app.proxyRemotePort=443
```

| Value | Default | What it does |
| --- | --- | --- |
| `app.serverPort` | `1080` | the server's port (`SERVER_PORT`), for HTTP, HTTPS, HTTP/2 and the control plane |
| `app.logLevel` | `INFO` | `MOCKSERVER_LOG_LEVEL`: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` or `OFF` |
| `app.proxyRemoteHost`, `app.proxyRemotePort` | none | forward every unmatched request to this host and port |
| `app.extraEnv` | `[]` | more environment entries: any property `mockserver.<name>` is `MOCKSERVER_<NAME>` |
| `image.repository`, `image.tag`, `image.digest` | `quay.io/oxidestack/mock-server`, the chart's version, none | the image; a digest pins it, and `tag` is then ignored |
| `image.repositoryNameAndTag` | none | a whole image reference in one value |
| `imagePullSecrets` | `[]` | secrets to pull the image from a private registry |
| `podLabels` | `{}` | more labels on the pods |
| `replicaCount` | `1` | the number of pods |
| `app.terminationGracePeriodSeconds` | `45` | seconds from the pod's deletion to `SIGKILL`: the pre-stop sleep, then `SIGTERM` and, with persistence on, the `stopDrainMillis` drain; keep it longer than their sum |
| `app.preStopSleepSeconds` | `5` | the pod sleeps this long before `SIGTERM`, so endpoints and load balancers stop sending to it first; `0` for none |
| `service.type`, `service.port` | `ClusterIP`, `1080` | the Service |

The pre-stop sleep is the kubelet's own `sleep` action, since the image has no shell. The readiness probe asks
`/mockserver/ready` every second from the pod's start (`failureThreshold: 20`); it answers `503` until the expectation
initialisers have loaded. With persistence on, the server drains requests in progress on `SIGTERM` for up to `stopDrainMillis` and writes its files
before it exits; otherwise it exits at once ([Operations](operations.md#stopping)).
The chart's README, [`charts/mock-server/README.md`](../../charts/mock-server/README.md), lists every value.

Some values have nothing to configure and are handled with a message: `app.jvmOptions` is accepted and ignored, as
there is no JVM, and the install's notes say so; `image.snapshot: true` and `image.variant: graaljs` are refused, as
there is no snapshot image and no JavaScript engine; `image.variant: http3` is the one image, which serves HTTP/3 when
`mockserver.http3Port` is set and that port is exposed as UDP on your Service. A values file written for the
`mockserver/mockserver` chart installs this one; the README's section on coming from that chart lists what differs
([Moving from MockServer](migrating.md)).

## Give it configuration files

The server reads `mockserver.properties`, expectation initialisers and certificates from `/config`. The chart puts
them there from its own values, or from a ConfigMap you manage.

### From the values

With `app.config.enabled`, the chart makes the ConfigMap from the files' text and points `MOCKSERVER_PROPERTY_FILE` at
it. A values file is the clear way to write them:

```yaml
app:
  config:
    enabled: true
    properties: |
      mockserver.initializationJsonPath=/config/initializerJson.json
      mockserver.enableCORSForAllResponses=true
    initializerJson: |
      [
        {
          "httpRequest": { "method": "GET", "path": "/inventory/42" },
          "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      ]
```

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.2 \
  --namespace mock-server -f values.yaml
```

On the command line, `--set` splits values at commas, which breaks JSON: use `--set-string` and escape each comma
(`\,`), or a values file. The pods carry a checksum of the ConfigMap, so an upgrade that changes the configuration
restarts them.

| Value | Default | What it does |
| --- | --- | --- |
| `app.config.enabled` | `false` | make the ConfigMap from the values below |
| `app.config.properties` | `""` | the text of `mockserver.properties` |
| `app.config.initializerJson` | `""` | the text of `initializerJson.json` |
| `app.config.extraFiles` | `{}` | more files, `{<name>: <text>}`, each at `/config/<name>` |

### From a ConfigMap of your own

A ConfigMap named `mockserver-config` in the release's namespace, made by hand or by your pipeline, is mounted at
`/config` when it exists. The image reads `/config/mockserver.properties` by itself; for a properties file of another
name, set `app.mountConfigMap=true` too.

| Value | Default | What it does |
| --- | --- | --- |
| `app.mountedConfigMapName` | `mockserver-config` | the ConfigMap mounted at `/config` |
| `app.propertiesFileName` | `mockserver.properties` | the properties file's name in it |
| `app.mountConfigMap` | `false` | point `MOCKSERVER_PROPERTY_FILE` at `/config/<propertiesFileName>` |

[Configuration](configuration.md) lists every property, and [Initializing
expectations](initializing-expectations.md) the initialiser's format.

## Add plugins

The server loads [callback plugins](../callback-plugins.md), WASM modules, from `/libs` and `/extensions`. Two values
mount them, read-only:

- `app.mountedLibsConfigMapName` names a ConfigMap of `.wasm` files (as `binaryData`), mounted at `/libs`; empty, the
  default, mounts nothing.
- `extensions.volume` takes any volume source (a ConfigMap, a Secret, a PersistentVolumeClaim), mounted at
  `/extensions`:

```yaml
extensions:
  volume:
    configMap:
      name: mock-server-plugins
```

The server loads no Java classes, so the chart refuses `extensions.classes` and `extensions.scanning` with a message.

## Persistent storage

The server holds expectations in memory, so they are gone when a pod restarts. With persistent storage on, it saves
them to a volume and loads them at start-up:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.2 \
  --namespace mock-server --set app.persistence.enabled=true
```

The chart then creates a 256 MiB PersistentVolumeClaim of the cluster's default StorageClass (or uses
`app.persistence.existingClaimName`), mounts it at `/persistence`, and sets:

- `MOCKSERVER_PERSIST_EXPECTATIONS=true`
- `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json`
- `MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json`

These are defaults: a property in `mockserver.properties` wins over them ([Configuration](configuration.md#how-a-value-is-read)),
so set the properties there for other paths, or to load nothing at start-up.

| Value | Default | What it does |
| --- | --- | --- |
| `app.persistence.enabled` | `false` | turn persistent storage on |
| `app.persistence.existingClaimName` | `""` | a claim of your own (GitOps, Terraform); empty: the chart creates one |
| `app.persistence.storageClass` | `""` | the created claim's StorageClass; empty: the cluster's default |
| `app.persistence.accessModes` | `[ReadWriteOnce]` | the created claim's access modes |
| `app.persistence.size` | `256Mi` | the created claim's size |
| `app.persistence.mountPath` | `/persistence` | where the volume is mounted |
| `app.persistence.annotations` | `{}` | the created claim's annotations |

The Deployment starts a new pod before it stops the old one; with a `ReadWriteOnce` claim, set
`strategy: {type: Recreate}` so the new pod can mount it.

### Write permissions

The pod runs as the image's user, `65532`, with `fsGroup: 65532`, so the volume is group-owned and writable. Set
`podSecurityContext` for what your storage needs (`fsGroup`, `fsGroupChangePolicy`, `runAsGroup`, `seccompProfile`);
what you set is merged with the defaults. The pod also has a read-only root filesystem, no capabilities and the
runtime's default seccomp profile.

### Several replicas sharing expectations

`clustering.enabled` makes the replicas one cluster, which finds its members through a headless Service and serves
the same expectations; every image can cluster. With persistence, give them a `ReadWriteMany` claim on a shared file
system (NFS, [AWS EFS](https://aws.amazon.com/efs/), [Azure Files](https://learn.microsoft.com/azure/storage/files/)):

```yaml
replicaCount: 3
clustering:
  enabled: true
app:
  persistence:
    enabled: true
    accessModes: [ReadWriteMany]
    storageClass: efs-sc
```

[Persisting expectations](persisting-expectations.md) explains how clustering works.

## One CA for every replica

To read HTTPS as a proxy, the server signs certificates with a certificate authority. `app.tls` gives every replica the
same one, so a client that trusts it trusts all of them: the CA's certificate and key, and optionally the server's
own certificate, as PEM values (`--set-file`) or a Secret of your own (`app.tls.existingSecretName`). They are mounted
read-only at `/tls`, and the server no longer creates a CA of its own.

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.2 \
  --namespace mock-server --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem
```

`app.dynamicCertificateDir.enabled` gives a CA the server creates, and its certificates, a writable directory, since
the root filesystem is read-only. [TLS](tls.md) covers the certificates themselves.

## Security and availability

| Value | Default | What it does |
| --- | --- | --- |
| `networkPolicy` | off | admits only the peers you name, and can restrict egress; off by default because the server forwards wherever its expectations say |
| `podDisruptionBudget` | on, `maxUnavailable: 1` | limits voluntary disruptions |
| `serviceMonitor` | off | a ServiceMonitor for the Prometheus operator ([Observability](observability.md)) |
| `strategy` | rolling update | the Deployment's update strategy |
| `topologySpreadConstraints` | none | how pods spread across nodes and zones |
| `nameOverride`, `fullnameOverride` | none | the names of the chart's objects |

The admission webhook that would inject a proxy sidecar into other pods is not part of the chart: `sidecar.enabled`
and `webhook.enabled` are refused, as its image is not published yet. Its source is `k8s-webhook/`, built by
`make webhook-image`; [Transparent proxy](transparent-proxy.md) shows how to run the server beside an application
without it.

## Reach the server

### Inside the cluster

The server is at `<release>.<namespace>.svc.cluster.local`, here `mock-server.mock-server.svc.cluster.local:1080`
([DNS for Services](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)). The install's notes
print the address and a `curl` for it.

### From your machine, through a port forward

Works with any cluster, local or remote (AKS, EKS, GKE):

```sh
kubectl -n mock-server port-forward svc/mock-server 1080:1080
```

The server is then at `http://localhost:1080`, and `curl -X PUT http://localhost:1080/mockserver/status` answers with
its ports.

### Through a node port

On a local cluster (minikube, microk8s), install with `--set service.type=NodePort`, then:

```sh
NODE_PORT=$(kubectl -n mock-server get service mock-server -o jsonpath='{.spec.ports[0].nodePort}')
NODE_IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[0].address}')
echo "http://$NODE_IP:$NODE_PORT"
```

### Through a load balancer

Docker Desktop's cluster serves `LoadBalancer` Services on `localhost`, and its node address cannot be reached from
the host. Install with `--set service.type=LoadBalancer --set service.port=1080`; the server is at
`http://localhost:1080`. On a cloud cluster, the load balancer's address is:

```sh
kubectl -n mock-server get service mock-server -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```
