# 初始化期望

<!-- languages:begin -->
[English](../../../guide/initializing-expectations.md) · [Русский](../../ru/guide/initializing-expectations.md) · **中文** · [Español](../../es/guide/initializing-expectations.md)
<!-- languages:end -->
<!-- translation of docs/guide/initializing-expectations.md: 9c0306a5007c -->

除了在服务器启动后再发送期望（expectation），你也可以给它一些文件，让它在启动时加载：期望的 JSON 文件、OpenAPI 规范，或两者兼有。这样服务器从第一个请求起就能作答，适合由 Docker Compose 或 Kubernetes 为整个测试套件启动的服务器，以及为手动测试保留的模拟环境。开启文件监视后，编辑文件会在服务器运行期间改变期望。

```mermaid
flowchart TD
    accTitle: mock-server 在启动时加载什么
    S[服务器启动] --> J[加载 initializationJsonPath 匹配的每个文件]
    J --> O[加载 initializationOpenAPIPath 匹配的每个规范]
    O --> R[GET /mockserver/ready 返回 200]
    R --> W{watchInitializationJson？}
    W -->|true| P[轮询这些文件，应用每一处变更]
```

## 从 JSON 文件加载期望

把期望写成 JSON 数组，与发送给 `PUT /mockserver/expectation` 的内容完全一样。下面这个文件 `expectations/inventory.json` 模拟[快速开始](../../../guide/getting-started.md)中的库存服务：

```json
[
  {
    "id": "inventory-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"] },
      "body": "{\"sku\": \"42\", \"inStock\": 3}"
    }
  },
  {
    "id": "inventory-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"7\", \"inStock\": 0}" }
  }
]
```

服务器启动时在 `initializationJsonPath` 中指定它。使用镜像时，挂载该目录并设置环境变量：

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
  quay.io/oxidestack/mock-server:9.2.1
```

使用二进制文件时，把它作为属性传入：

```sh
mock-server run -p 1080 -Dmockserver.initializationJsonPath=expectations/inventory.json
```

第一个请求由该文件作答（本页的示例检查无法运行这一步：它需要用该文件启动的服务器）：

```sh nocheck
curl -s http://localhost:1080/inventory/42
```

路径可以是绝对路径，或相对于服务器运行目录的路径；服务器也会在它的类路径根中查找（[配置](configuration.md)）。文件包含 `PUT /mockserver/expectation` 所接受的一切：所有动作、前置和后置动作、步骤、场景、模板。对象回调（`httpResponseObjectCallback`、`httpForwardObjectCallback`）可以加载，但没有客户端连接来接收它们时不起任何作用。

### 加载多个文件

`initializationJsonPath` 是一个 glob，因此一个设置就能加载整个目录树。`expectations/**/*.json` 会同时加载 `expectations/inventory.json` 和 `expectations/orders/payments.json`：

| 模式 | 匹配 |
| --- | --- |
| `*` | 单个目录名内的任意字符 |
| `**` | 跨目录的任意字符，包括没有字符 |
| `?` | 恰好一个字符 |
| `[abc]`, `[a-z]`, `[!a-c]` | 集合中的一个字符、范围内的一个字符，或不在其中的一个字符；方括号内的 `*`、`?` 和 `\` 就是它们本身，`-` 在方括号中位于首位时就是它本身 |
| `{json,yaml}` | 以逗号分隔的任一模式；分组不能嵌套 |
| `\*` | 特殊字符本身；`\\` 是一个反斜杠 |

### 让编辑器帮你

JSON Schema Store 把文件名 `mockserverInitialization.json`、`*mockserver*Initialization.json` 和 `mockserver*.json` 映射到期望格式的模式，因此使用它的 VS Code、IntelliJ 和其他编辑器会在你输入时补全这类文件中的字段并标出错误。服务器自身用于校验的模式在本仓库的 `spec/mockserver/schema/` 下（文件对应 `expectations.json`）。

### 无效的期望会怎样

服务器加载它能加载的内容，并在日志中告诉你其余的情况：

- 校验失败的期望，例如 `statusCode` 为 `2000`，会被跳过，并给出一条指明其位置和路径的 `WARN`；文件的其余部分照常加载。
- 不存在或不是 JSON 的文件会被跳过，并给出一条 `WARN`。
- 每个加载成功的文件都会经过[检查（lint）](../../../guide/troubleshooting-matching.md)：一条 `WARN` 列出永远无法匹配的期望，例如路径缺少开头的 `/`，或被更早的期望遮蔽。它们按原样加载。
- 两个 `id` 相同的期望，无论在同一个文件还是不同文件中，都会保留后一个，并放在前一个的位置上，与 `PUT /mockserver/expectation` 的行为相同。日志和 `mockserver lint` 把它报告为 `DUPLICATE_ID`。

当只加载一半的服务器比没有还糟时，例如在 CI 中，请设置 `failOnInitializationError=true`：任何被跳过的期望或文件都会让服务器停止，并以状态 `1` 退出。

`GET /mockserver/ready` 在文件加载完成之前返回 `503`，之后返回 `200`，这样就绪探针或测试的等待不会开始得过早。

## 从 OpenAPI 规范加载期望

`initializationOpenAPIPath` 指定 YAML 或 JSON 格式的 OpenAPI v3 规范，同样可以是 glob。服务器为每个操作创建一个期望，以该操作的示例作答，或以根据其模式生成的示例作答。下面是订单服务的规范 `specs/orders.yaml`，它定义了带示例的 `GET /orders/{orderId}`（这是第二个服务器，示例检查不会启动它）：

```sh nocheck
mock-server run -p 1080 -Dmockserver.initializationOpenAPIPath=specs/orders.yaml
curl -s http://localhost:1080/orders/1001
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

两个设置可以一起使用：先加载 JSON 文件，再加载规范。[OpenAPI](../../../guide/openapi.md) 说明了操作如何变成期望，以及如何选择响应。

## 文件变化时重新加载

当 `watchInitializationJson=true` 时，服务器每隔 `watchInitializationJsonPollPeriodMillis`（默认 `5000`）轮询这些文件，并应用变化：

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH='/config/**/*.json' \
  -e MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- 仍在文件中的期望，按其 `id` 匹配，就地更新。
- 离开文件的期望被移除；文件中新增的期望被添加。
- 通过 API 创建的期望不受影响。
- 新期望在文件的顺序中占据它的位置。重新排列已有期望不会改变它们的匹配顺序：为此请给它们设置 `priority`。

请给被监视文件中的每个期望设置一个 `id`，这样编辑会更新它而不是替换它。`initializationOpenAPIPath` 所指定的规范也会被监视。

## 通过代码初始化

`initializationClass` 指定启动时调用的初始化器：它返回要加载的期望。服务器不加载 Java 类，因此该名称必须是某个[回调插件](../../../callback-plugins.md)通过 `CallbackClass::new().with_initializer(...)` 导出的；对于任何其他名称，服务器会记录一条 `WARN` 并在没有它的情况下启动。

```rust
use mock_server_callback_sdk::{CallbackClass, CallbackError, ExpectationInitializer, Value, json};

struct Inventory;

impl ExpectationInitializer for Inventory {
    fn initialize_expectations(&self) -> Result<Value, CallbackError> {
        Ok(json!([
            {"httpRequest": {"path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}
        ]))
    }
}

fn classes() -> Vec<(String, CallbackClass)> {
    vec![("com.example.InventoryInitializer".into(), CallbackClass::new().with_initializer(Inventory))]
}

mock_server_callback_sdk::export_callback_classes!(classes());
```

没有用于启动本服务器的 Maven 插件，因此也没有 Maven 初始化器类：请在测试之前启动镜像或二进制文件（[运行服务器](../../../guide/running.md)），配合 JSON 初始化器，或从测试中发送期望。

## 在重启之间保留期望

加载只是一个往返的一半：设置 `persistExpectations=true` 后，每当期望变化，服务器就把它们写入 `persistedExpectationsPath`。把这两个设置指向同一个文件，通过 API 创建的期望就能在重启后保留（[持久化期望](../../../guide/persisting-expectations.md)）。

当该文件同时也是启动时加载的文件时，其中无法加载的期望会在第一次保存时丢失。因此在那次保存之前，服务器会把该文件复制一次，保存为它旁边的 `<file>.invalid-entries-<timestamp>.bak`，并记录一条指明该副本的 `WARN`。如果副本无法写入，服务器就不会覆盖保存该文件。

录制的流量可以用同样的方式保留：`persistRecordedExpectations` 把代理时记录的期望写入 `persistedRecordedExpectationsPath`，该文件之后可用 `initializationJsonPath` 加载，而 `persistRecordedRequestsToDisk` 把每次交互以 NDJSON 追加到 `persistedRecordedRequestsPath`。

## 在服务器之间共享期望

多个服务器可以共享同一组期望：

- **集群。** 设置 `stateBackend=infinispan` 和 `clusterEnabled=true` 后，同一 `clusterName` 的节点会在期望、场景状态和匹配计数变化时进行复制；除非开启 `clusterVerifyFanIn`，每个节点保留自己的已记录请求。集群功能内置于二进制文件和每个镜像中。
- **共享文件。** 监视并持久化共享卷（NFS、EFS、Azure Files）上同一个文件的节点，会在下一次轮询时获取彼此的变更：

```sh
MOCKSERVER_INITIALIZATION_JSON_PATH=/shared/expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/shared/expectations.json \
mock-server run -p 1080
```

[集中式部署](centralised-deployment.md)涵盖了这两种方式，并附有 Compose 和 Helm 示例。

## 参考

| 属性 | 默认值 | 含义 |
| --- | --- | --- |
| `initializationJsonPath` | 无 | 启动时加载的期望 JSON 文件，glob |
| `initializationOpenAPIPath` | 无 | 启动时加载的 OpenAPI 规范，glob |
| `initializationClass` | 无 | 回调插件导出的初始化器 |
| `watchInitializationJson` | `false` | 在 JSON 和 OpenAPI 文件变化时重新加载 |
| `watchInitializationJsonPollPeriodMillis` | `5000` | 读取被监视文件的频率；小于 `1` 按 `1` 计 |
| `failOnInitializationError` | `false` | 当文件或期望无法加载时停止服务器 |
| `persistExpectations` | `false` | 每次变化时把期望写入文件 |
| `persistedExpectationsPath` | `persistedExpectations.json` | 写入位置 |
| `persistRecordedExpectations` | `false` | 写入代理时记录的期望 |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | 写入位置 |
| `persistRecordedRequestsToDisk` | `false` | 把每次记录的交互以 NDJSON 追加 |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | 写入位置 |

每一项都可以作为系统属性（`-Dmockserver.initializationJsonPath=...`）、环境变量（`MOCKSERVER_INITIALIZATION_JSON_PATH`）或在属性文件中设置（[配置](configuration.md)）。持久化路径只在启动时读取：`PUT /mockserver/configuration` 无法改变服务器的写入位置。

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 在文件中编写期望 | [创建期望](creating-expectations.md) |
| 从 HAR、Postman、Pact 或 WireMock 文件创建期望 | [导入期望](importing-expectations.md) |
| 保留通过 API 创建的期望 | [持久化期望](../../../guide/persisting-expectations.md) |
| 找出已加载的期望为何不匹配 | [排查匹配问题](../../../guide/troubleshooting-matching.md) |
