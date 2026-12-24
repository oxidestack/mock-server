# Helm 与 Kubernetes

<!-- languages:begin -->
[English](../../../guide/kubernetes.md) · [Русский](../../ru/guide/kubernetes.md) · **中文** · [Español](../../es/guide/kubernetes.md)
<!-- languages:end -->
<!-- translation of docs/guide/kubernetes.md: f7e217a3f5f8 -->

Chart `charts/mock-server` 在 Kubernetes 集群中运行 mock-server，既可以作为团队所测试服务的模拟，也可以作为真实服务前面的代理。
本页介绍如何安装、配置它，如何为它提供文件、存储和证书颁发机构，以及如何从集群内部和外部访问服务器。

需要 Kubernetes 1.30 或更高版本（`Chart.yaml` 中的 `kubeVersion`）和 Helm 3.8 或更高版本（用于 OCI chart）。

```mermaid
flowchart TD
    accTitle: Chart 在发布所在命名空间中创建的内容
    S[Service mock-server，端口 1080] --> P[Deployment mock-server 的 Pod]
    C[ConfigMap，挂载到 /config] --> P
    V[PersistentVolumeClaim，位于 /persistence，可选] --> P
    T[含 CA 的 Secret，位于 /tls，可选] --> P
    B[PodDisruptionBudget] -.-> P
```

## 安装 chart

Chart 随每个版本发布，版本号与发行版一致，作为 OCI 制品放在 quay.io 上。它是公开的，因此无需登录，也无需 `helm repo add`：

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.1 \
  --namespace mock-server --create-namespace
```

随后服务器在命名空间 `mock-server` 中运行，使用 chart 的 [`values.yaml`](../../../../charts/mock-server/values.yaml)
中的默认值，网络允许访问它的每个命名空间都可以通过 `mock-server.mock-server.svc.cluster.local:1080` 访问。等待它就绪并测试：

```sh
kubectl -n mock-server rollout status deployment mock-server
helm test -n mock-server mock-server
```

`helm test` 通过发布的 Service 创建一个期望（expectation），请求它，若没有收到应答则失败。服务器的日志，其前几行列出了它启动时使用的环境变量和命令行：

```sh
kubectl -n mock-server logs --tail=100 -l app.kubernetes.io/instance=mock-server
```

删除该发布：

```sh
helm uninstall -n mock-server mock-server
```

### chart 的其他来源

| 来源 | 命令 |
| --- | --- |
| ghcr.io 镜像（摘要和签名相同） | `helm upgrade --install mock-server oci://ghcr.io/oxidestack/charts/mock-server --version 9.4.1` |
| [GitHub 发行版](https://github.com/oxidestack/mock-server/releases)上的软件包 `mock-server-<version>.tgz`，附带签名和来源证明（provenance） | `helm upgrade --install mock-server ./mock-server-9.4.1.tgz` |
| 本仓库的克隆 | `helm upgrade --install mock-server charts/mock-server` |

`helm show chart oci://quay.io/oxidestack/charts/mock-server --version 9.4.1` 显示某个版本的元数据，
[quay.io](https://quay.io/repository/oxidestack/charts/mock-server) 列出所有版本。若要在私有仓库（Harbor、Artifactory、ECR、GAR、ACR）中保留一份副本：

```sh
helm pull oci://quay.io/oxidestack/charts/mock-server --version 9.4.1
helm push mock-server-9.4.1.tgz oci://<your registry>/<namespace>
```

此 chart 没有 HTTP chart 仓库。

### 验证 chart 签名

发布工作流用 [cosign](https://docs.sigstore.dev/cosign/overview/) 以无密钥（keyless）方式对 chart 签名，与镜像相同（[安装](installation.md)）：

```sh
cosign verify quay.io/oxidestack/charts/mock-server:9.4.1 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.4.1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

会打印出有效的签名，`cosign` 以 `0` 退出。

## 配置服务器

用 `--set` 设置值，或通过 `-f` 使用值文件。若要让服务器成为代理，把所有未匹配的请求转发到支付服务商的沙箱：

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.1 \
  --namespace mock-server --set app.proxyRemoteHost=sandbox.example.com --set app.proxyRemotePort=443
```

| 值 | 默认值 | 作用 |
| --- | --- | --- |
| `app.serverPort` | `1080` | 服务器端口（`SERVER_PORT`），用于 HTTP、HTTPS、HTTP/2 和控制面 |
| `app.logLevel` | `INFO` | `MOCKSERVER_LOG_LEVEL`：`TRACE`、`DEBUG`、`INFO`、`WARN`、`ERROR` 或 `OFF` |
| `app.proxyRemoteHost`、`app.proxyRemotePort` | 无 | 把每个未匹配的请求转发到该主机和端口 |
| `app.extraEnv` | `[]` | 更多环境变量条目：任何属性 `mockserver.<name>` 即 `MOCKSERVER_<NAME>` |
| `image.repository`、`image.tag`、`image.digest` | `quay.io/oxidestack/mock-server`、chart 的版本、无 | 镜像；设置摘要即固定镜像，此时 `tag` 被忽略 |
| `image.repositoryNameAndTag` | 无 | 用一个值给出完整的镜像引用 |
| `imagePullSecrets` | `[]` | 从私有仓库拉取镜像所用的 Secret |
| `podLabels` | `{}` | Pod 上的更多标签 |
| `replicaCount` | `1` | Pod 数量 |
| `app.terminationGracePeriodSeconds` | `45` | 从删除 Pod 到 `SIGKILL` 的秒数：先是停止前的休眠，然后是 `SIGTERM`，启用持久化时还有 `stopDrainMillis` 的排空；应大于它们之和 |
| `app.preStopSleepSeconds` | `5` | Pod 在 `SIGTERM` 之前休眠这么久，使 endpoints 和负载均衡器先停止向它发送流量；`0` 表示不休眠 |
| `service.type`、`service.port` | `ClusterIP`、`1080` | Service |

停止前的休眠是 kubelet 自带的 `sleep` 动作，因为镜像中没有 shell。就绪探针从 Pod 启动起每秒请求一次 `/mockserver/ready`
（`failureThreshold: 20`）；在期望初始化器加载完成之前，它返回 `503`。启用持久化时，服务器收到 `SIGTERM` 会最多等待 `stopDrainMillis` 让处理中的请求完成并写出文件后再退出；否则立即退出（[运维](operations.md)）。
Chart 的 README [`charts/mock-server/README.md`](../../../../charts/mock-server/README.md) 列出了每个值。

有些值没有可配置的内容，chart 会以一条消息处理：`app.jvmOptions` 被接受但被忽略，因为没有 JVM，安装说明中也这样写；
`image.snapshot: true` 和 `image.variant: graaljs` 被拒绝，因为没有快照镜像，也没有 JavaScript 引擎；
`image.variant: http3` 就是唯一的那个镜像，当设置了 `mockserver.http3Port` 且该端口在你的 Service 上以 UDP 暴露时，它提供 HTTP/3。
为 `mockserver/mockserver` chart 写的值文件可以用来安装本 chart；README 中关于从那个 chart 迁移的一节列出了差异（[从 MockServer 迁移](migrating.md)）。

## 提供配置文件

服务器从 `/config` 读取 `mockserver.properties`、期望初始化器和证书。Chart 根据自己的值，或根据你管理的 ConfigMap，把它们放到那里。

### 来自值

启用 `app.config.enabled` 后，chart 用这些文件的文本创建 ConfigMap，并让 `MOCKSERVER_PROPERTY_FILE` 指向它。用值文件来写它们最清晰：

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
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.1 \
  --namespace mock-server -f values.yaml
```

在命令行上，`--set` 会按逗号拆分值，这会破坏 JSON：请使用 `--set-string` 并转义每个逗号（`\,`），或使用值文件。
Pod 带有 ConfigMap 的校验和，因此改变配置的升级会重启它们。

| 值 | 默认值 | 作用 |
| --- | --- | --- |
| `app.config.enabled` | `false` | 用下面的值创建 ConfigMap |
| `app.config.properties` | `""` | `mockserver.properties` 的文本 |
| `app.config.initializerJson` | `""` | `initializerJson.json` 的文本 |
| `app.config.extraFiles` | `{}` | 更多文件，`{<name>: <text>}`，每个位于 `/config/<name>` |

### 来自你自己的 ConfigMap

发布命名空间中名为 `mockserver-config` 的 ConfigMap（手工创建或由你的流水线创建），存在时会挂载到 `/config`。
镜像会自行读取 `/config/mockserver.properties`；若属性文件使用其他名称，还需设置 `app.mountConfigMap=true`。

| 值 | 默认值 | 作用 |
| --- | --- | --- |
| `app.mountedConfigMapName` | `mockserver-config` | 挂载到 `/config` 的 ConfigMap |
| `app.propertiesFileName` | `mockserver.properties` | 其中属性文件的名称 |
| `app.mountConfigMap` | `false` | 让 `MOCKSERVER_PROPERTY_FILE` 指向 `/config/<propertiesFileName>` |

[配置](configuration.md)列出了每个属性，[初始化期望](initializing-expectations.md)说明了初始化器的格式。

## 添加插件

服务器从 `/libs` 和 `/extensions` 加载[回调插件](../../../callback-plugins.md)，即 WASM 模块。两个值以只读方式挂载它们：

- `app.mountedLibsConfigMapName` 指定一个含 `.wasm` 文件（作为 `binaryData`）的 ConfigMap，挂载到 `/libs`；为空（默认）则不挂载任何内容。
- `extensions.volume` 接受任何卷来源（ConfigMap、Secret、PersistentVolumeClaim），挂载到 `/extensions`：

```yaml
extensions:
  volume:
    configMap:
      name: mock-server-plugins
```

服务器不加载 Java 类，因此 chart 会拒绝 `extensions.classes` 和 `extensions.scanning` 并给出一条消息。

## 持久化存储

服务器把期望保存在内存中，因此 Pod 重启后它们就消失了。开启持久化存储后，它会把期望保存到卷上，并在启动时加载：

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.1 \
  --namespace mock-server --set app.persistence.enabled=true
```

随后 chart 会基于集群默认的 StorageClass 创建一个 256 MiB 的 PersistentVolumeClaim（或使用
`app.persistence.existingClaimName`），把它挂载到 `/persistence`，并设置：

- `MOCKSERVER_PERSIST_EXPECTATIONS=true`
- `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json`
- `MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json`

这些是默认值：`mockserver.properties` 中的属性优先于它们（[配置](configuration.md)），因此要使用其他路径，或在启动时不加载任何内容，请在那里设置属性。

| 值 | 默认值 | 作用 |
| --- | --- | --- |
| `app.persistence.enabled` | `false` | 开启持久化存储 |
| `app.persistence.existingClaimName` | `""` | 你自己的 claim（GitOps、Terraform）；为空：由 chart 创建 |
| `app.persistence.storageClass` | `""` | 所创建 claim 的 StorageClass；为空：集群默认值 |
| `app.persistence.accessModes` | `[ReadWriteOnce]` | 所创建 claim 的访问模式 |
| `app.persistence.size` | `256Mi` | 所创建 claim 的大小 |
| `app.persistence.mountPath` | `/persistence` | 卷的挂载位置 |
| `app.persistence.annotations` | `{}` | 所创建 claim 的注解 |

Deployment 会先启动新 Pod，再停止旧 Pod；若使用 `ReadWriteOnce` 的 claim，请设置 `strategy: {type: Recreate}`，以便新 Pod 能挂载它。

### 写入权限

Pod 以镜像的用户 `65532` 运行，`fsGroup: 65532`，因此卷属于该组并且可写。按存储的需要设置 `podSecurityContext`
（`fsGroup`、`fsGroupChangePolicy`、`runAsGroup`、`seccompProfile`）；你设置的内容会与默认值合并。
Pod 还具有只读根文件系统、没有 capabilities，并使用运行时的默认 seccomp 配置。

### 多个副本共享期望

`clustering.enabled` 让各副本组成一个集群，它通过 headless Service 发现成员，并提供相同的期望；任何镜像都可以组成集群。
若同时使用持久化，请给它们一个位于共享文件系统（NFS、[AWS EFS](https://aws.amazon.com/efs/)、
[Azure Files](https://learn.microsoft.com/azure/storage/files/)）上的 `ReadWriteMany` claim：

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

[持久化期望](persisting-expectations.md)说明了集群如何工作。

## 所有副本共用一个 CA

要以代理身份读取 HTTPS，服务器会用证书颁发机构签发证书。`app.tls` 让每个副本使用同一个 CA，因此信任它的客户端就信任所有副本：
包括 CA 的证书和私钥，以及可选的服务器自身证书，以 PEM 值（`--set-file`）或你自己的 Secret（`app.tls.existingSecretName`）提供。
它们以只读方式挂载到 `/tls`，服务器不再创建自己的 CA。

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.4.1 \
  --namespace mock-server --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem
```

`app.dynamicCertificateDir.enabled` 给服务器自己创建的 CA 及其证书提供一个可写目录，因为根文件系统是只读的。证书本身见 [TLS](tls.md)。

## 安全与可用性

| 值 | 默认值 | 作用 |
| --- | --- | --- |
| `networkPolicy` | 关 | 只允许你指定的对端，并可限制出站流量；默认关闭，因为服务器会按其期望所指转发到任何地方 |
| `podDisruptionBudget` | 开，`maxUnavailable: 1` | 限制自愿中断 |
| `serviceMonitor` | 关 | 用于 Prometheus operator 的 ServiceMonitor（[可观测性](observability.md)） |
| `strategy` | 滚动更新 | Deployment 的更新策略 |
| `topologySpreadConstraints` | 无 | Pod 如何分布在节点和可用区上 |
| `nameOverride`、`fullnameOverride` | 无 | chart 对象的名称 |

会向其他 Pod 注入代理 sidecar 的准入 webhook 不属于该 chart：`sidecar.enabled` 和 `webhook.enabled` 被拒绝，因为其镜像尚未发布。
它的源码在 `k8s-webhook/`，由 `make webhook-image` 构建；[透明代理](transparent-proxy.md)说明了如何在没有它的情况下让服务器与应用并排运行。

## 访问服务器

### 集群内部

服务器位于 `<release>.<namespace>.svc.cluster.local`，此处为 `mock-server.mock-server.svc.cluster.local:1080`
（[Service 的 DNS](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)）。安装说明会打印该地址和对应的 `curl` 命令。

### 从你的机器，通过端口转发

适用于任何集群，本地的或远程的（AKS、EKS、GKE）：

```sh
kubectl -n mock-server port-forward svc/mock-server 1080:1080
```

随后服务器位于 `http://localhost:1080`，`curl -X PUT http://localhost:1080/mockserver/status` 会返回它的端口。

### 通过 node port

在本地集群（minikube、microk8s）上，使用 `--set service.type=NodePort` 安装，然后：

```sh
NODE_PORT=$(kubectl -n mock-server get service mock-server -o jsonpath='{.spec.ports[0].nodePort}')
NODE_IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[0].address}')
echo "http://$NODE_IP:$NODE_PORT"
```

### 通过负载均衡器

Docker Desktop 的集群在 `localhost` 上提供 `LoadBalancer` 类型的 Service，而主机无法访问它的节点地址。
使用 `--set service.type=LoadBalancer --set service.port=1080` 安装；服务器位于 `http://localhost:1080`。在云集群上，负载均衡器的地址是：

```sh
kubectl -n mock-server get service mock-server -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```
