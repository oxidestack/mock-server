# Helm and Kubernetes

mock-server has a Helm chart of its own, `charts/mock-server`, which runs the server in any Kubernetes cluster, as a
mock or as a proxy. Its values are named as in MockServer's chart, so a values file written for that chart installs
this one; MockServer's chart itself runs this image too. This page installs the chart, configures it, and reaches the
server it runs.

The chart needs Kubernetes 1.30 or later (`kubeVersion` in `Chart.yaml`) and Helm 3.8 or later for OCI charts.

## Deploying the chart

There are four ways to deploy it:

1. [from the OCI registry](#deploy-via-oci-registry) (recommended);
2. [from MockServer's chart repository](#deploy-via-chart-repository), with MockServer's chart;
3. [from the package](#deploy-via-package) attached to the release;
4. [from local source](#deploy-via-local-source), a clone of this repository.

### Deploy via OCI registry

The chart is published to quay.io as an OCI artifact, with each release, at the release's version. No `helm repo add`
is needed: `helm install` pulls straight from `oci://`:

```sh
helm upgrade --install --kube-context <your kube context> --namespace mock-server --create-namespace \
  --version 9.2.0-rc.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

To see a version's chart metadata without installing it:

```sh
helm show chart oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1
```

[`quay.io/repository/oxidestack/charts/mock-server`](https://quay.io/repository/oxidestack/charts/mock-server) lists
every published version. The chart is public: pulling or installing it needs no login. It is mirrored, with the same
digest and signature, to `oci://ghcr.io/oxidestack/charts/mock-server`.

To mirror the chart into a private OCI registry (Harbor, Artifactory, ECR, GAR, ACR and the like):

```sh
helm pull oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1
helm push mock-server-9.2.0-rc.1.tgz oci://<your-private-registry>/<namespace>
```

### Verifying the chart signature

Every released chart is signed with [cosign](https://docs.sigstore.dev/cosign/overview/), keyless, by the release
workflow, as the image is ([Installation](installation.md#verifying-an-image)). Verify it before installing:

```sh
cosign verify quay.io/oxidestack/charts/mock-server:9.2.0-rc.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.2.0-rc.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

A successful verification prints the verified signature and exits with status 0.

### Deploy via chart repository

This project publishes no HTTP chart repository. MockServer's repository, `https://www.mock-server.com`, serves
MockServer's chart, which runs this image when it is told to:

```sh
helm repo add mockserver https://www.mock-server.com
helm repo update
helm upgrade --install --kube-context <your kube context> --namespace mockserver --create-namespace \
  --set image.repositoryNameAndTag=quay.io/oxidestack/mock-server:9.2.0-rc.1 \
  --version 9.2.0 mockserver mockserver/mockserver
```

If Helm answers `Error: failed to download "mockserver/mockserver" at version "9.2.0"`, update its local cache of the
repository with `helm repo update`. [MockServer's chart with this image](#mockservers-chart-with-this-image) says
what that chart does with this image.

### Deploy via package

Each [GitHub release](https://github.com/oxidestack/mock-server/releases) carries the chart's package,
`mock-server-<version>.tgz`, with its signature and provenance. Install it from the file:

```sh
helm upgrade --install --namespace mock-server --create-namespace mock-server ./mock-server-9.2.0-rc.1.tgz
```

### Deploy via local source

In a clone of this repository:

```sh
helm upgrade --install --namespace mock-server --create-namespace mock-server charts/mock-server
```

Each command above installs the server into the namespace `mock-server` with the default configuration, the chart's
[`values.yaml`](../../charts/mock-server/values.yaml). The server is then at `mock-server.mock-server.svc.cluster.local`,
for any namespace whose network policy lets it call the `mock-server` namespace.

### Chart deployment status

The logs:

```sh
kubectl -n mock-server logs --tail=100 -l app.kubernetes.io/instance=mock-server
```

or open the dashboard, `/mockserver/dashboard`. To wait until the deployment is complete:

```sh
kubectl -n mock-server rollout status deployment mock-server
```

To see the pods' status without waiting (`Running` once started):

```sh
kubectl -n mock-server get po -l app.kubernetes.io/instance=mock-server
```

`helm test` creates an expectation through the release's Service, asks for it, and fails unless its response comes
back:

```sh
helm test -n mock-server mock-server
```

To remove the release:

```sh
helm uninstall -n mock-server mock-server
```

## Basic configuration

Set values with `--set`:

```sh
helm upgrade --install --namespace mock-server --set app.serverPort=1080 --set app.logLevel=INFO \
  mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1
```

The basic values, named as in MockServer's chart:

| Value | Default | What it does |
| --- | --- | --- |
| `app.serverPort` | `1080` | the port the server listens on (`SERVER_PORT`), for HTTP, HTTPS, HTTP/2 and the control plane alike |
| `app.logLevel` | `INFO` | `MOCKSERVER_LOG_LEVEL`: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` or `OFF` |
| `app.proxyRemoteHost` | none | `PROXY_REMOTE_HOST`: every unmatched request is forwarded there |
| `app.proxyRemotePort` | none | `PROXY_REMOTE_PORT`, with `proxyRemoteHost` |
| `app.extraEnv` | `[]` | further environment entries; any `mockserver.*` property is `MOCKSERVER_<NAME>` |
| `image.repository`, `image.tag`, `image.digest` | `quay.io/oxidestack/mock-server`, the chart's version, none | the image; a digest pins it, and `tag` is then ignored |
| `image.repositoryNameAndTag` | none | a whole image reference, MockServer's chart's way to name another image |
| `podLabels` | `{}` | extra labels on the pods |
| `imagePullSecrets` | `[]` | secrets to pull the image from a private registry |
| `app.terminationGracePeriodSeconds` | `45` | seconds from the pod's deletion to `SIGKILL`: the pre-stop sleep, then `SIGTERM` |
| `app.preStopSleepSeconds` | `5` | before `SIGTERM`, the pod sleeps this long, so endpoints and load balancers stop sending to it first; `0` for none |

The pre-stop sleep is the kubelet's own `sleep` action, since the image has no shell for an `exec` hook. The readiness
probe asks `/mockserver/ready` every second from the pod's start (`periodSeconds: 1`, `failureThreshold: 20`); it
answers 503 until the expectation initialisers have loaded, then 200.

> [!WARNING]
> **Differs from MockServer.** Some of MockServer's chart values have nothing to configure here. `app.jvmOptions` is
> accepted and ignored, and the install's notes say so: there is no JVM. `image.snapshot: true` and
> `image.variant: graaljs` are refused with a message: there is no snapshot image and no GraalJS, so a JavaScript
> template fails here as on MockServer's standard image. `image.variant: http3` is the default image, which serves
> HTTP/3: set `mockserver.http3Port` and expose that port as UDP on your Service. The chart's defaults also differ:
> `app.preStopSleepSeconds` is `5`, not `0`, and the Service is `ClusterIP`, not `NodePort`. The server does not drain
> on `SIGTERM` ([Operations](operations.md#stopping)).

For example, to forward unmatched requests to another host:

```sh
helm upgrade --install --namespace mock-server --set app.serverPort=1080 \
  --set app.proxyRemoteHost=www.mock-server.com --set app.proxyRemotePort=443 \
  mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1
```

The server's first log lines list the environment variables and command line it was started with:

```sh
kubectl -n mock-server logs -l app.kubernetes.io/instance=mock-server
```

The chart's README, [`charts/mock-server/README.md`](../../charts/mock-server/README.md), lists every value.

## Detailed configuration

Configuration files (`mockserver.properties`, an expectation initialiser, TLS certificates) reach the server in one of
two ways:

1. **inline**, in the chart's values (recommended);
2. **an external ConfigMap**, created apart from the chart, by hand or by your pipeline.

Both are mounted into the container at `/config`. [Configuration](configuration.md) lists every property.

### Option 1: inline configuration

Set `app.config.enabled=true` and give the files' content as values. The chart creates the ConfigMap with the release,
and points `MOCKSERVER_PROPERTY_FILE` at it:

```sh
helm upgrade --install --namespace mock-server \
  --set app.config.enabled=true \
  --set app.config.properties="mockserver.initializationJsonPath=/config/initializerJson.json" \
  --set-string 'app.config.initializerJson=[{"httpRequest":{"path":"/example"}\,"httpResponse":{"body":"response"}}]' \
  mock-server charts/mock-server
```

Helm's `--set` takes a comma as the separator between values, which breaks JSON: use `--set-string` with each comma
escaped (`\,`) for a short value, and a values file for anything more:

```yaml
app:
  config:
    enabled: true
    properties: |
      mockserver.initializationJsonPath=/config/initializerJson.json
      mockserver.enableCORSForAPI=true
      mockserver.enableCORSForAllResponses=true
    initializerJson: |
      [
        {
          "httpRequest": { "path": "/example" },
          "httpResponse": { "body": "some response" }
        }
      ]
```

```sh
helm upgrade --install --namespace mock-server -f values.yaml mock-server charts/mock-server
```

The pods carry a checksum of the ConfigMap, so `helm upgrade` restarts them whenever the configuration changes, and
the server always runs with the latest.

| Value | Default | What it does |
| --- | --- | --- |
| `app.config.enabled` | `false` | create the ConfigMap from the values below |
| `app.config.properties` | `""` | the text of `mockserver.properties` |
| `app.config.initializerJson` | `""` | the text of `initializerJson.json` |
| `app.config.extraFiles` | `{}` | further files, `{<name>: <text>}`, each at `/config/<name>` (TLS certificates, for example) |

### Option 2: external ConfigMap

A ConfigMap named `mockserver-config` (or the name you give) in the release's namespace is mounted at `/config`; when
there is none, nothing is mounted. It holds `mockserver.properties` and the files it names, such as an
expectation initialiser (*Initializing expectations*) or your own TLS CA, certificate or private key, each read from
`/config`.

| Value | Default | What it does |
| --- | --- | --- |
| `app.mountedConfigMapName` | `mockserver-config` | the ConfigMap to mount at `/config` |
| `app.propertiesFileName` | `mockserver.properties` | the properties file's name in it |
| `app.mountConfigMap` | `false` | point `MOCKSERVER_PROPERTY_FILE` at `/config/<propertiesFileName>` |

The image reads `/config/mockserver.properties` by itself; for a properties file of another name, set
`app.mountConfigMap=true` too:

```sh
helm upgrade --install --namespace mock-server --set app.mountedConfigMapName=other-mockserver-config \
  --set app.propertiesFileName=other-mockserver.properties --set app.mountConfigMap=true \
  mock-server charts/mock-server
```

## Extending the class path

MockServer's chart mounts a ConfigMap of jars at `/libs` for class callbacks and initializer classes. Here `/libs`
holds callback plugins: `app.mountedLibsConfigMapName` names a ConfigMap of `.wasm` plugins (as `binaryData`),
mounted read-only at `/libs`. It is empty by default, so nothing is mounted.

```sh
helm upgrade --install --namespace mock-server --set app.mountedLibsConfigMapName=mock-server-plugins \
  mock-server charts/mock-server
```

> [!WARNING]
> **Differs from MockServer.** MockServer's chart mounts its config ConfigMap at `/libs` by default and puts its jars
> on the class path. This server loads no Java classes: a class callback names a callback that a
> [callback plugin](../callback-plugins.md) provides. See [the divergences](../divergences.md) ("Where callback
> classes come from").

## Extensions

`extensions.volume` mounts any volume source (a ConfigMap, a Secret, a PersistentVolumeClaim) read-only at
`/extensions`, where every image loads callback plugins from:

```yaml
extensions:
  volume:
    configMap:
      name: mock-server-plugins
```

> [!WARNING]
> **Not in this server.** MockServer loads Java extension classes from `/extensions`, named by `extensions.classes`
> and found by `extensions.scanning`. This server loads no Java classes, so the chart refuses both values with a
> message. See [the divergences](../divergences.md) ("Where extension classes come from").

## Persistent storage

The server holds expectations in memory, so on Kubernetes they are lost when a pod restarts. To keep them across
restarts, turn on persistent storage: the chart creates (or uses) a PersistentVolumeClaim and has the server save its
expectations there and load them at start-up.

### Quick start

```sh
helm upgrade --install --namespace mock-server --set app.persistence.enabled=true mock-server charts/mock-server
```

This creates a 256 MiB claim of the cluster's default StorageClass, and persists the expectations to it.

### How it works

With `app.persistence.enabled=true`, the chart:

1. creates a PersistentVolumeClaim, unless `app.persistence.existingClaimName` names one;
2. mounts it in the container at `/persistence` (`app.persistence.mountPath`);
3. sets the environment that turns persistence on:
   - `MOCKSERVER_PERSIST_EXPECTATIONS=true`
   - `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json`
   - `MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json`

These variables are defaults: a property in your `mockserver.properties` takes precedence over them
([Configuration](configuration.md#how-a-value-is-read)). Set the properties there for other paths, or to load nothing
at start-up.

### Persistence values

| Value | Default | What it does |
| --- | --- | --- |
| `app.persistence.enabled` | `false` | turn persistent storage on |
| `app.persistence.existingClaimName` | `""` | a claim of your own; empty: the chart creates one |
| `app.persistence.storageClass` | `""` | the created claim's StorageClass; empty: the cluster's default |
| `app.persistence.accessModes` | `[ReadWriteOnce]` | the created claim's access modes |
| `app.persistence.size` | `256Mi` | the created claim's size |
| `app.persistence.mountPath` | `/persistence` | where the volume is mounted |
| `app.persistence.annotations` | `{}` | the created claim's annotations |

### Pod securityContext (write permissions)

The pod must be able to write to the volume. `podSecurityContext` is the pod's `securityContext`; the chart's default
runs the pod as the image's user, `65532`, with `fsGroup: 65532`, so the volume is group-owned by that user and
writable. Set `fsGroup` (or `fsGroupChangePolicy`, `runAsGroup`, `seccompProfile`) for what your cluster needs; what
you set is merged with the defaults:

```sh
helm upgrade --install --namespace mock-server --set app.persistence.enabled=true \
  --set podSecurityContext.fsGroup=2000 mock-server charts/mock-server
```

> [!WARNING]
> **Differs from MockServer.** MockServer's chart sets no pod `securityContext` by default (`podSecurityContext: {}`).
> This chart runs the pod as a non-root user with a read-only root filesystem, no capability and the runtime's default
> seccomp profile.

### Example: a chart-managed claim

```yaml
app:
  persistence:
    enabled: true
    storageClass: "gp3"
    size: 1Gi
```

```sh
helm upgrade --install --namespace mock-server -f values.yaml mock-server charts/mock-server
```

The Deployment's default update strategy starts a new pod before stopping the old one; with a `ReadWriteOnce` claim,
set `strategy: {type: Recreate}` so the new pod can mount it.

### Example: an existing claim

For claims you manage yourself (GitOps, Terraform):

```sh
helm upgrade --install --namespace mock-server --set app.persistence.enabled=true \
  --set app.persistence.existingClaimName=my-mockserver-data mock-server charts/mock-server
```

### Example: clustering with shared storage

For a clustered deployment, use a `ReadWriteMany` claim on a shared file system (NFS,
[AWS EFS](https://aws.amazon.com/efs/), [Azure Files](https://learn.microsoft.com/azure/storage/files/)):

```yaml
replicaCount: 3

clustering:
  enabled: true

app:
  persistence:
    enabled: true
    accessModes:
      - ReadWriteMany
    storageClass: "efs-sc"
```

`clustering.enabled` clusters the replicas through a headless Service (JGroups' DNS_PING), so they serve the same
expectations; every image can cluster, and no `clustered` image is needed. *Persisting expectations* covers how
clustering works.

## TLS

`app.tls` gives every replica the same CA, so a client trusts all of them: the CA certificate and key, and optionally
the server's own certificate, as PEM values (`--set-file`) or as a Secret of your own (`app.tls.existingSecretName`).
They are mounted read-only at `/tls`, and dynamic CA creation is turned off.

```sh
helm upgrade --install --namespace mock-server --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server charts/mock-server
```

`app.dynamicCertificateDir.enabled` gives a dynamically created CA and its leaf certificates a writable directory,
since the root filesystem is read-only.

## Only in this chart

> [!NOTE]
> **Only in this server.** The chart adds values MockServer's chart does not have: `networkPolicy` (off by default,
> because a mock server forwards wherever its expectations say; it admits only the peers you name, and can restrict
> egress), `podDisruptionBudget` (on, `maxUnavailable: 1`), `serviceMonitor` for the Prometheus operator, `strategy`,
> the probes, `nameOverride`/`fullnameOverride`, `image.tag`/`image.digest`, and `topologySpreadConstraints`.

## The server's URL

### Local Kubernetes cluster (minikube, microk8s)

The chart's Service is `ClusterIP`. To reach it from outside the cluster through a node port, install with
`--set service.type=NodePort`, then:

```sh
export NODE_PORT=$(kubectl get -n mock-server -o jsonpath="{.spec.ports[0].nodePort}" services mock-server)
export NODE_IP=$(kubectl get nodes -n mock-server -o jsonpath="{.items[0].status.addresses[0].address}")
export MOCKSERVER_HOST=$NODE_IP:$NODE_PORT
echo http://$MOCKSERVER_HOST
```

To test the installation, this answers the ports the server listens on:

```sh
curl -v -X PUT http://$MOCKSERVER_HOST/mockserver/status
```

### Docker Desktop

[Docker Desktop](https://www.docker.com/products/docker-desktop/) exposes `LoadBalancer` services on `localhost`. Its
node's address cannot be reached from the host, so expose the server as a `LoadBalancer` on port 1080:

```sh
helm upgrade --install --namespace mock-server --set service.type=LoadBalancer --set service.port=1080 \
  mock-server charts/mock-server
```

The server is then at `http://localhost:1080`. For a `LoadBalancer` Service, Kubernetes gives its address:

```sh
export SERVICE_IP=$(kubectl get svc --namespace mock-server mock-server -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')
export MOCKSERVER_HOST=$SERVICE_IP:1080
echo http://$MOCKSERVER_HOST
```

### A remote cluster (AKS, EKS and the like), through a port forward

```sh
kubectl -n mock-server port-forward svc/mock-server 1080:1080 &
export MOCKSERVER_HOST=127.0.0.1:1080
echo http://$MOCKSERVER_HOST
```

### Inside the cluster

With the cluster's [DNS](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/), the server is at
`<release name>.<namespace>.svc.cluster.local`: `mock-server.mock-server.svc.cluster.local` for the commands above.
The install's notes print the address and a `curl` for it.

## Helm delete

To remove the chart completely:

```sh
helm uninstall -n mock-server mock-server
```

## MockServer's chart with this image

MockServer's own chart keeps working with this image through `image.repositoryNameAndTag`
([Deploy via chart repository](#deploy-via-chart-repository)), and the container cases of `make container-tests` run
it that way. Its JVM options are ignored, its default `/libs` mount of jars loads nothing, and its `clustered` image
switch is not needed. This chart's README, "Coming from MockServer's chart", lists what differs between the two charts.

## The admission webhook

> [!WARNING]
> **Not in this server.** MockServer's chart can inject its transparent-proxy sidecar into other pods through an
> admission webhook (`sidecar.enabled`, `webhook.enabled`). This chart refuses both values: the webhook's image is not
> published yet. Its source is in this repository (`k8s-webhook/`), built by `make webhook-image`.

---

*Derived from MockServer's documentation, [Helm & Kubernetes](https://www.mock-server.com/where/kubernetes.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
