# 持久化期望

<!-- languages:begin -->
[English](../../../guide/persisting-expectations.md) · [Русский](../../ru/guide/persisting-expectations.md) · **中文** · [Español](../../es/guide/persisting-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/persisting-expectations.md: bba803a751c9 -->

服务器把期望保存在内存中，因此重启后它是空的。这适合测试套件，因为套件每次都会设置自己所需的内容。运行时间更长的服务器，
例如开发环境共用的模拟服务或演示环境，应当保留人们在上面设置的内容：此时它会在期望发生变化时把期望写入文件，并在启动时读回。

```mermaid
sequenceDiagram
    accTitle: 期望通过文件在重启后保留
    accDescr: 每次更改期望都会重写文件；下次启动时，服务器根据该文件创建期望。
    participant U as 你
    participant M as mock-server
    participant F as expectations.json
    U->>M: PUT /mockserver/expectation
    M->>F: 写入每个活动期望
    M-->>U: 201 Created
    Note over M: 服务器停止后再次启动
    F->>M: 启动时读取
    U->>M: GET /inventory/42
    M-->>U: 200，来自恢复的期望
```

本页的示例是前端团队开发时所用的库存服务的模拟。它为商品 42 提供响应，并且在服务器因升级而重启后仍应如此。

## 在重启之间保留期望

给服务器一个同时用于两件事的文件：`--persist` 把期望写入其中，`--init` 在启动时从中创建期望。

```sh
mock-server run -p 1080 --persist expectations.json --init expectations.json
```

使用镜像时，把文件放在镜像用户（`65532`）可写的卷上，并在环境变量中指明它：

```sh
docker run --rm -p 1080:1080 -v "$PWD/mocks:/mocks" \
  -e MOCKSERVER_PERSIST_EXPECTATIONS=true \
  -e MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/mocks/expectations.json \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/expectations.json \
  quay.io/oxidestack/mock-server:9.2.1
```

只用 `--persist` 会写文件但不会读回：如果没有用 `--init` 指向同一个文件，下次启动就是空的。

现在像在任何服务器上一样设置商品 42。它可以使用两次：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "stock-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" },
  "times": { "remainingTimes": 2 }
}'
```

服务器已立即把它写入文件，采用 REST API 的格式，并填入了默认值：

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

文件会跟随活动期望的每一次变化：创建、更新或清除一个期望，使用一个期望（其剩余次数递减），一个期望过期，以及重置（重置后文件为
`[]`）。对商品 42 发出一次请求后，文件中是 `"remainingTimes" : 1`；重启服务器后，商品 42 还会被响应一次，之后不再响应。

由于该文件就是普通的期望 JSON，你也可以手工编写、纳入版本控制，并用它启动任何服务器（[初始化期望](initializing-expectations.md)）。

### 服务器无法加载的期望

当服务器从它自己也写入的文件启动时，一个它无法加载的期望（无效的状态码、无法解析的 matcher）会在第一次保存时消失。因此在该次保存之前，
服务器会把文件一次性复制到同目录下的 `expectations.json.invalid-entries-<timestamp>.bak`，并记录一条指明该副本的警告：请在副本中修复期望，
再复制回去。如果无法写入副本，服务器会记录一条错误，并且不会覆盖原文件；它会在下次保存时重试。

若想改为中止启动，请把 `failOnInitializationError` 设为 `true`：此后任何服务器无法加载的期望都会使启动失败（[配置](configuration.md)）。

## 保留代理录制的内容

当服务器把请求[转发或代理](proxy.md)到真实服务时，它会把每次交互录制为一个期望，该期望会以同样方式回答同样的请求
（[录制与回放](record-and-replay.md)）。开启 `persistRecordedExpectations` 后，它会在转发每个请求时把这些期望写入单独的文件。
之后启动的服务器把该文件作为 `initializationJsonPath`，就能在没有真实服务的情况下根据录制内容作答：

```sh
mock-server run -p 1080 --proxy-to inventory.example.com:443 \
  -Dmockserver.persistRecordedExpectations=true \
  -Dmockserver.persistedRecordedExpectationsPath=recorded.json
# later, without the real service
mock-server run -p 1080 --init recorded.json
```

该文件与 `--persist` 写入的文件相互独立；两者可以同时开启，路径不同。

如果需要的是流量本身的归档而不是期望，`persistRecordedRequestsToDisk` 会把服务器记录的每次交互（无论转发的还是模拟的）追加到一个
NDJSON 文件（默认 `recordedRequests.ndjson`）中，每行是一个紧凑的 JSON 对象，包含请求和响应。该文件以追加方式打开，因此会在多次重启间持续增长，
直到你将其截断。行是分小批写入的，强制终止可能丢失最后几 KB。正文在 `maxLoggedBodyBytes` 在内存中缩短它们之前就被完整写入，
所以归档保留全部内容，而 `maxEventLogSizeInBytes` 让服务器的内存保持较小（[性能](performance.md)）。

## 在 Kubernetes 上

Pod 自己的文件在其重启时会丢失。Helm chart 把文件放在 PersistentVolumeClaim 上，并为你设置这三个属性：

```sh
helm upgrade --install mock-server charts/mock-server \
  --set app.persistence.enabled=true
```

chart 会创建该 claim（256 MiB，`ReadWriteOnce`，挂载在 `/persistence`），除非 `existingClaimName` 指定了你自己的 claim。多个副本需要在共享文件系统
（如 NFS、Amazon EFS 或 Azure Files）上的 `ReadWriteMany` claim（[Helm 与 Kubernetes](kubernetes.md)）。

## 在云存储桶中

服务器可以不用本地磁盘，而把持久化的期望、录制的流量和夹具文件保存在对象存储中：这对于多个短生命周期的 CI runner 或不共享卷的节点很有用。
用 `blobStoreType` 选择存储，并在 `blobStoreModules` 中列出你用到的存储；未列出的存储会使启动失败。

| `blobStoreType` | 存储 | 需要 |
| --- | --- | --- |
| `filesystem` | 本地磁盘（默认） | |
| `s3` | Amazon S3，或 MinIO、LocalStack 等 S3 兼容存储 | `blobStoreBucket`、`blobStoreRegion`；兼容存储还需 `blobStoreEndpoint` |
| `gcs` | Google Cloud Storage | `blobStoreBucket`；用 `blobStoreProjectId` 覆盖项目 |
| `azure` | Azure Blob Storage | `blobStoreContainer`、`blobStoreConnectionString` |
| `memory` | 服务器的内存：持久化代码会运行，但不存储任何内容 | |

S3 凭据来自标准 AWS 链（环境变量、配置文件、实例或 IRSA 角色），除非由 `blobStoreAccessKeyId` 和 `blobStoreSecretAccessKey` 提供；
GCS 使用 Application Default Credentials；Azure 连接字符串包含账户、其密钥和端点，服务器据此签发账户 SAS。
`blobStoreKeyPrefix` 把每个对象放在一个前缀之下，使多个部署可以共用一个存储桶。

```sh
MOCKSERVER_BLOB_STORE_MODULES=s3 \
MOCKSERVER_BLOB_STORE_TYPE=s3 \
MOCKSERVER_BLOB_STORE_BUCKET=team-mocks \
MOCKSERVER_BLOB_STORE_REGION=eu-west-1 \
MOCKSERVER_BLOB_STORE_KEY_PREFIX=ci-shared/ \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
mock-server run -p 1080
```

使用云存储时，服务器在启动时会自行从中恢复持久化的期望：不需要 `--init`，因为它读取的是本地磁盘。对象的名称由前缀和 `persistedExpectationsPath`
的**文件名**（不含其目录）组成：使用默认的 `persistedExpectations.json` 和上面的前缀，就是 `ci-shared/persistedExpectations.json`。
当新服务器的存储桶、前缀和文件名与写入这些期望的服务器相同时，它就能找到期望；对于不应共享期望的部署，请给它们各自的前缀。
如果什么也没找到，服务器会以 `INFO` 级别记录它查找的名称。

以完整本地路径写入的对象（例如 `ci-shared/var/folders/T/persistedExpectations.json`）无法在该名称下找到；请在启动前把它重命名一次，
例如用 `aws s3 mv`、`gsutil mv`，或 `az storage blob copy` 加删除。

恢复发生在服务器开始监听之前，最长等待 `blobStoreRestoreTimeoutSeconds`（默认 10）。如果在此时间内无法连接存储，服务器会记录一条警告并在没有这些期望的情况下启动，
这样就不会使就绪探针失败；`0` 表示跳过恢复。

## 在多个服务器之间共享期望

多个服务器可以提供同一组期望，用于高可用或滚动更新。有两种方式；包含 Docker Compose 和 Helm chart 的完整配置见[集中式部署](centralised-deployment.md)。

```mermaid
flowchart TD
    accTitle: 服务器共享期望的两种方式
    accDescr: 集群节点之间直接相互复制状态；文件共享节点在共享卷上写入并重新读取同一个文件。
    C1[集群节点 1] -->|复制每次变更| C2[集群节点 2]
    C2 -->|复制每次变更| C1
    S1[文件节点 1] -->|写入并重新读取| F[(共享卷上的 expectations.json)]
    S2[文件节点 2] -->|写入并重新读取| F
```

**集群**会在状态变化时在节点之间复制状态：期望、场景状态、CRUD 存储和混沌配置只要有一个节点写入，就会出现在每个节点上，
有限的 `times` 在整个集群中统一计数。集群功能包含在每个二进制文件和镜像中；在每个节点上设置同样的三个属性即可启用：

| 属性 | 默认值 | 设为 |
| --- | --- | --- |
| `stateBackend` | `memory` | `infinispan` |
| `clusterEnabled` | `false` | `true` |
| `clusterName` | `mockserver-cluster` | 所有共享状态的节点使用同一个名称 |

录制的请求保留在接收它们的节点上，所以验证只能看到该节点的请求。若要跨集群验证，请设置 `clusterVerifyFanIn=true`，并在 `clusterVerifyFanInPeers`
中列出其他节点（`http://mock-server-1:1080,http://mock-server-2:1080`）：此后，次数验证和对录制请求的获取也会询问对等节点。序列和仪表盘的实时流量仍是各节点独立的。
如果控制面受凭据保护，请给各节点设置 `clusterFanInPeerAuthToken`（每个节点相同），用于向对等节点出示。

**共享文件**不需要服务器之间建立连接。每个服务器都持久化到它们都能写入的卷上的同一个文件（同一主机、NFS、Amazon EFS、Azure Files），
从它启动，并监视其他服务器所做的更改；若共用一台主机，则各自使用自己的端口：

```sh
mock-server run -p 1080 --persist /shared/expectations.json --init /shared/expectations.json --watch
```

变更会在其他服务器下次读取该文件时到达它们（`--watch` 每 5 秒检查一次，即 `watchInitializationJsonPollPeriodMillis`），因此这种方式适合服务器数量少、设置很少变化的情况。

## 参考

每个属性都可以设为 `-Dmockserver.<name>=…`、环境变量中的 `MOCKSERVER_<NAME>`（`persistExpectations` 对应
`MOCKSERVER_PERSIST_EXPECTATIONS`），或写在属性文件中（[配置](configuration.md)）。文件路径只能在启动前设置：
修改其中之一的 `PUT /mockserver/configuration` 会被忽略并给出警告。

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `persistExpectations` | `false` | 活动期望每次变化时把它们写入文件（`--persist`） |
| `persistedExpectationsPath` | `persistedExpectations.json` | 该文件（`--persist <file>`） |
| `initializationJsonPath` | 无 | 启动时根据此 JSON 文件或匹配 glob 的文件创建期望（`--init`） |
| `initializationOpenAPIPath` | 无 | 启动时根据 OpenAPI 规范创建期望（`--openapi`） |
| `initializationClass` | 无 | 由[回调插件](../../../callback-plugins.md)提供的初始化器；没有时服务器会警告该设置无效 |
| `watchInitializationJson` | `false` | 初始化文件变化时重新读取（`--watch`）；具有相同 `id` 的期望会原地更新 |
| `watchInitializationJsonPollPeriodMillis` | `5000` | 检查被监视文件的频率 |
| `failOnInitializationError` | `false` | 初始化器无法加载，或其中的期望被跳过时使启动失败 |
| `persistRecordedExpectations` | `false` | 把由转发请求录制的期望写入文件 |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | 该文件 |
| `persistRecordedRequestsToDisk` | `false` | 把每次录制的交互追加到 NDJSON 文件 |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | 该文件 |
| `blobStoreType`、`blobStoreModules` 及 `blobStore…` 设置 | `filesystem` | [在云存储桶中](#在云存储桶中) |
| `stateBackend`、`clusterEnabled`、`clusterName`、`clusterVerifyFanIn…` | `memory`、`false` | [在多个服务器之间共享期望](#在多个服务器之间共享期望) |

无法读取的初始化文件会被记录一次警告，服务器在没有它的情况下启动；可读文件中的无效期望会被跳过，并给出指明其位置、id 和路径的警告，其余的照常加载。
在较慢的初始化器运行期间，`GET /mockserver/ready` 返回 `503`，完成后返回 `200`。
