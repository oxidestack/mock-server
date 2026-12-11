# 集中式部署

<!-- languages:begin -->
[English](../../../guide/centralised-deployment.md) · [Русский](../../ru/guide/centralised-deployment.md) · **中文** · [Español](../../es/guide/centralised-deployment.md)
<!-- languages:end -->
<!-- translation of docs/guide/centralised-deployment.md: 087d1cb44334 -->

当多个流水线、测试套件或团队共用同一个服务器部署，而不是为每个测试各启动一个时，有三种运行方式：一个共享服务器、一组共享状态的服务器集群，或者一个把期望保存在磁盘上的服务器。本页逐一介绍，并在[选择部署方式](#选择部署方式)中比较它们。
无论采用哪一种，期望和录制内容也都可以存放在云对象存储中。

## 方案 1：单个共享实例

一个服务器，或者 `replicas: 1` 的 Kubernetes Deployment，承接所有流量，并把期望、场景状态和 CRUD 数据保存在内存中。不需要任何其他东西。它适合几个共用一套稳定期望、
并且能接受服务器重启期间暂时不可用的团队。

```mermaid
flowchart LR
    accTitle: 多个团队的流水线共用一个服务器，前面可以有负载均衡器
    A["A 团队流水线"] --> LB["负载均衡器（可选）"]
    B["B 团队流水线"] --> LB
    C["C 团队流水线"] --> LB
    LB --> M["mock-server，状态在内存中"]
```

```bash nocheck
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

使用 Helm chart（[Kubernetes](../../../guide/kubernetes.md)）：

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

同时共用服务器的测试套件不能回答彼此的请求：请在每个期望的请求匹配器中放入本次运行的标识符（UUID），作为请求头或 cookie，或者给每个套件一个[命名空间](configuration.md)（[并行运行测试](../../../guide/running-tests-in-parallel.md)）。

| | |
| --- | --- |
| 可用性 | 单点故障：重启期间，所有团队都要等待 |
| 规模 | 一个服务器可以承受很高的请求速率（[性能](../../../guide/performance.md)），但只能通过集群来扩展 |
| 持久性 | 重启时期望会丢失，除非已[持久化](#方案-3仅靠持久化) |
| 工作量 | 最少：一个进程，默认配置 |

## 方案 2：集群化高可用服务器组

多个服务器位于负载均衡器之后并共享状态，因此丢失一个不会丢失任何内容，更多服务器承担更多负载，滚动更新也没有停机时间。集群功能内置于二进制文件中：每个镜像都可以加入集群，只需
`stateBackend=infinispan`、`clusterEnabled=true`，以及服务器之间供 JGroups 传输使用的网络。

```mermaid
flowchart TD
    accTitle: 流水线通过负载均衡器访问三个集群服务器，服务器之间复制状态
    P["团队流水线"] --> LB["负载均衡器"]
    LB --> A["服务器 A"]
    LB --> B["服务器 B"]
    LB --> C["服务器 C"]
    A <-- "复制的状态（JGroups，REPL_SYNC）" --> B
    B <-- "复制的状态" --> C
```

### 服务器共享什么

在写入返回之前同步复制到每个服务器，因此任何服务器都可以立即作答：

- 期望，随着添加、修改和删除而同步；
- 场景状态，各服务器之间使用 compare-and-set 进行状态转换；
- CRUD 存储；
- 混沌配置（HTTP 服务、TCP、gRPC）；
- 有次数限制的期望的使用计数：`Times.exactly(3)` 在整个集群中只回答三次，除非关闭了 [`clusterSharedTimesEnabled`](configuration.md)。

被复制的存储运行在每个服务器内部；无需另外运行数据网格。服务器使用 JGroups 和 Infinispan 的线路协议通信。

每个服务器各自保留：

- **事件日志，因而也包括验证。** `verify` 只询问接收到它的那个服务器，而在负载均衡器之后，它应当统计的请求可能已经去了另一个服务器。开启 [`clusterVerifyFanIn`](configuration.md)，
  并把 [`clusterVerifyFanInPeers`](configuration.md) 设为其他服务器的基础 URL：接收到计数验证（`exactly`、`atLeast`、`atMost`、`between`）或已记录请求检索的服务器，会向其对等方索取它们的记录，
  并为整个集群作答；若某个对等方无法联系，则失败，而不是依据部分数据作答。控制面启用认证时，请在每个服务器上设置
  [`clusterFanInPeerAuthToken`](configuration.md)（`Bearer <jwt>`），否则对等方会拒绝这些查询。顺序验证、响应验证和仪表盘的日志仍然按服务器各自保留。没有 fan-in 时，请把每个验证发送给接收该请求的服务器，
  或者在每个服务器上验证然后求和。
- **场景触发器。** 哪些场景在哪些事件上触发，是按服务器注册的；它们引起的状态变化会被复制。
- **时钟。** 混沌配置的存活时间按每个服务器自己的时钟运行；在某个服务器上执行 `PUT /mockserver/clock` 之后，各服务器的过期时间可能不同。用 `DELETE` 删除配置，可以在各处得到相同的结果。

### 配置集群

| 属性 | 环境变量 | 默认值 | 设置为 |
| --- | --- | --- | --- |
| [`stateBackend`](configuration.md) | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| [`clusterEnabled`](configuration.md) | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true`；设为 `false` 时，Infinispan 后端单独运行，这样无需集群即可测试该路径 |
| [`clusterName`](configuration.md) | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | 同一集群的每个服务器使用相同的名称 |
| [`clusterTransportConfig`](configuration.md) | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | 供单个进程使用的回环协议栈 | 带 TCP 传输的 JGroups XML 文件，或内置的 `jgroups-kubernetes.xml`；网络上的服务器必须设置 |

服务器运行的 JGroups 协议有 `TCP`、`SHARED_LOOPBACK`、`TCPPING`、`dns.DNS_PING`、`SHARED_LOOPBACK_PING`、`MERGE3`、`FD_ALL3`、`VERIFY_SUSPECT2`、`pbcast.NAKACK2`、`UNICAST3`、`pbcast.STABLE`、`pbcast.GMS`、
`UFC`、`MFC` 和 `FRAG2`；协议栈中出现其他协议时，启动会以 `unsupported protocol <name>` 中止。向 Kubernetes API 查询的 `KUBE_PING` 不在其中；`TCPPING`（固定成员列表）和 `dns.DNS_PING` 在其中。
每个协议都在 [JGroups 手册](https://jgroups.org/manual5/index.html#protlist)中有说明。

### Docker Compose，两个服务器

带固定成员列表的 TCP 协议栈，`jgroups-tcp.xml`：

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

### 使用 Helm chart 的 Kubernetes

chart 只需要 `clustering.enabled=true` 和多于一个副本。它随后会设置上面的四个变量，添加一个用于发现的 headless Service，把 `JGROUPS_DNS_QUERY` 设为它，并在每个 Pod 上开放 JGroups 端口（7800）：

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

headless Service 没有 cluster IP，并且会发布尚未就绪的 Pod；`DNS_PING` 查询 `<release>-headless.<namespace>.svc.cluster.local`，得到每个 Pod 的地址，因此集群的形成不需要 RBAC，
也不需要访问 Kubernetes API。若要使用其他发现方式或更多调优，可以通过 `app.config.extraFiles` 给 chart 提供你自己的 JGroups 文件：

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

### 让每台服务器使用同一个 CA

> [!WARNING]
> 使用 [`dynamicallyCreateCertificateAuthorityCertificate`](configuration.md) 时，每个服务器会生成自己的 CA，因此信任某一服务器 `mockserver-ca.pem` 的客户端，在负载均衡器把它转到另一个服务器时，
> 会时不时地 TLS 失败。服务器不会对此发出警告：请让所有服务器改用同一个 CA。

在 Kubernetes 上，通过 chart 的 `app.tls` 值把 CA 放进 Secret（绝不能放进 ConfigMap：其中有私钥），这些值同时会关闭动态生成：

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 -f cluster-values.yaml \
  --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

不要把私钥放进源码管理：用 `--set-file` 传入，或者自己创建 Secret，并通过 `app.tls.create=false` 和 `app.tls.existingSecretName` 指定它的名称。在其他环境中，请在每个服务器上设置
[`certificateAuthorityCertificate`](configuration.md) 和 [`certificateAuthorityPrivateKey`](configuration.md)。

### 检查成员

`GET /mockserver/cluster` 给出某个服务器眼中的集群：它看到多少成员、哪个是协调者、哪个是它自己。可以在健康检查或脚本中调用它，确认每个服务器都已加入并且彼此一致。未组成集群的服务器同样会应答，
返回 `"clustered": false`，并以自己为唯一成员，因此无论部署方式如何，工具都可以调用它：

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

集群中的服务器返回 `"clustered": true`，带有它的 `clusterName`，每个成员一个条目。开启指标后，仪表 `mock_server_cluster_members` 会携带成员数，供图表和告警使用（[可观测性](../../../guide/observability.md)）。

### 需要关注什么

| | |
| --- | --- |
| 可用性 | 没有单点故障；可以在负载均衡器之后逐个滚动更新服务器 |
| 验证 | 除非开启 fan-in，否则按服务器各自进行（[见上](#服务器共享什么)） |
| 证书 | 所有服务器使用同一个 CA（[见上](#让每台服务器使用同一个-ca)） |
| 淘汰 | 有界的期望存储按近似的最近最少使用原则淘汰；服务器的匹配器缓存在下次协调之前可能多保留一项 |
| 传输 | 默认的回环协议栈只能到达同一进程内的服务器；真正的集群需要 TCP 协议栈 |
| 工作量 | JGroups 网络，以及在 Kubernetes 上的 headless Service：比单个服务器涉及更多组成部分 |

## 方案 3：仅靠持久化

一个服务器，不组成集群，它把期望写入磁盘并在启动时读回，因此重启不会丢失任何内容。没有集群，没有其他依赖。

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -v /var/mock-server:/persistence \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

镜像以用户 65532 运行：宿主机目录必须对它可写。使用 chart 时，`app.persistence.enabled=true` 起同样的作用：

```bash nocheck
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 --set app.persistence.enabled=true \
  mock-server oci://quay.io/oxidestack/charts/mock-server
```

一切仍然运行在一个服务器上，有方案 1 的单点故障，也无法横向扩展；写入过程中发生崩溃，可能使文件缺少最近的更改，直到下一次写入。详情见[持久化期望](../../../guide/persisting-expectations.md)。

## 云 blob 存储

持久化的期望、录制的流量和夹具文件默认存放在本地磁盘（[`blobStoreType`](configuration.md) 为 `filesystem`）。当多个服务器，或短暂存在的 CI 运行器，必须在没有共享卷（NFS、EFS、Azure Files）的情况下共享它们时，
可以改为存放到对象存储：共享的夹具库、由一个作业录制并由另一个作业回放的磁带、比任何 Pod 都活得更久的快照。它可以与三种方案中的任何一种配合使用。

| `blobStoreType` | 存储 | 需要 |
| --- | --- | --- |
| `s3` | Amazon S3，以及与 S3 兼容的存储，如 MinIO 和 LocalStack | `blobStoreBucket`；`blobStoreRegion`、`blobStoreEndpoint`、`blobStoreAccessKeyId` 和 `blobStoreSecretAccessKey` 可选 |
| `gcs` | Google Cloud Storage | `blobStoreBucket`；`blobStoreProjectId` 和 `blobStoreEndpoint` 可选 |
| `azure` | Azure Blob Storage | `blobStoreContainer` 和 `blobStoreConnectionString` |

这三种存储都内置于二进制文件中，只要 [`blobStoreModules`](configuration.md) 列出其中一种，它就可用；否则云端 `blobStoreType` 会使启动中止。`blobStoreKeyPrefix` 让多个部署可以共用一个存储桶。
没有显式密钥时，S3 使用默认的 AWS 凭证链（环境、配置文件、实例角色或 IRSA 角色），GCS 使用应用默认凭据。全部属性见[云 blob 存储配置](configuration.md)，
持久化和录制的期望如何存放见[持久化期望](../../../guide/persisting-expectations.md)。

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_BLOB_STORE_MODULES=s3 \
  -e MOCKSERVER_BLOB_STORE_TYPE=s3 \
  -e MOCKSERVER_BLOB_STORE_BUCKET=inventory-fixtures \
  -e MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
  -e MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
  quay.io/oxidestack/mock-server:9.2.1
```

## 选择部署方式

| | 方案 1，单个服务器 | 方案 2，集群 | 方案 3，单个持久化服务器 |
| --- | --- | --- | --- |
| 无需额外配置 | 是 | 否：需要 JGroups 传输 | 是 |
| 丢失一个服务器后仍可用 | 否 | 是 | 否 |
| 重启后保留期望 | 否 | 是，通过复制 | 是，在磁盘上 |
| 可在负载均衡器之后横向扩展 | 否 | 是 | 否 |
| `verify` 能看到每个请求 | 是 | 需要 `clusterVerifyFanIn` | 是 |
| `Times` 限制是全局的 | 是 | 是，通过 compare-and-set | 是 |
| 工作量最少 | 是 | 否 | 是 |

[Kubernetes](../../../guide/kubernetes.md) 是 chart 的参考；[性能](../../../guide/performance.md)给出单个服务器的吞吐量。
