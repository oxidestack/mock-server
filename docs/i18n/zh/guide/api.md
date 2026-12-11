# API 参考

<!-- languages:begin -->
[English](../../../guide/api.md) · [Русский](../../ru/guide/api.md) · **中文** · [Español](../../es/guide/api.md)
<!-- languages:end -->
<!-- translation of docs/guide/api.md: 1b19cae45cc0 -->

服务器在同一个端口上有两张面孔。**控制面**（control plane）是 `/mockserver/` 下的所有路径，是测试和工具用来创建期望、
验证请求和读取日志的 REST API。**数据面**（data plane）是其余所有请求，由服务器按期望作答。本页列出控制面的操作；
完整的契约是一份 OpenAPI 文档，保存在仓库的 `spec/mockserver/mockserver-openapi.yaml`，并由服务器自身提供：

```bash
curl -s -o mockserver-openapi.yaml http://localhost:1080/mockserver/openapi.yaml
head -3 mockserver-openapi.yaml
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
```

请求体按 `spec/mockserver/schema/` 中的 JSON schema 检查；不符合的请求会得到 `400` 响应，并说明错误所在。每个操作
也可以通过不带 `/mockserver` 的路径访问（`PUT /expectation`、`PUT /reset`），旧版客户端使用这种形式。客户端库
（[客户端](clients.md)）封装了这些调用。

```mermaid
flowchart LR
    accTitle: 控制面与数据面共用一个端口
    T["你的测试"] -- "PUT /mockserver/expectation, /verify, /retrieve" --> CP["控制面 /mockserver/*"]
    A["被测代码"] -- "GET /inventory/42" --> DP["数据面：其他所有路径"]
    CP --> S[("期望与事件日志")]
    DP --> S
```

## 创建期望

`PUT /mockserver/expectation` 接受一个期望或一个数组，并以 `201` 响应，返回存储后的期望，其中 id、优先级、次数和
存活时间均已填好：

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "id": "inventory-42",
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "httpResponse": {"statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}"}
}'
```

```bash
curl -s http://localhost:1080/inventory/42
```

```text
{"sku":"42","inStock":7}
```

请求匹配器、动作（响应、转发、回调、错误）、次数、优先级和其他字段见[创建期望](creating-expectations.md)，其 schema 为
`spec/mockserver/schema/expectation.json`。期望也可以来自 OpenAPI 或 Swagger 文档（`PUT /mockserver/openapi`，
[OpenAPI](openapi.md)）、HAR、Postman、WireMock、Mountebank、Mockoon 或录制的流量（`PUT /mockserver/import`，
[导入期望](importing-expectations.md)），启动时还可以来自文件（`--init`、`--openapi`、
[`initializationJsonPath`](configuration.md)、
[`initializationOpenAPIPath`](configuration.md)）。

## 验证、检索、清除

```bash status=202
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {"method": "GET", "path": "/inventory/42"},
  "times": {"atLeast": 1}
}'
```

| 操作 | 请求 | 作用 |
| --- | --- | --- |
| 验证次数 | `PUT /mockserver/verify` | 收到请求的次数符合要求时返回 `202`，否则返回 `406` 并说明差异（[验证](verification.md)） |
| 验证顺序 | `PUT /mockserver/verifySequence` | 同上，针对按给定顺序出现的请求 |
| 检索 | `PUT /mockserver/retrieve?type=...` | `requests`（默认）、`request_responses`、`recorded_expectations`、`active_expectations`、`logs`、`metrics`；`format=` 可取 `json`（默认）、`log_entries`、`har`，或某个代码生成器或导出格式 |
| 清除 | `PUT /mockserver/clear?type=...` | `all`（默认）、`log` 或 `expectations`，作用于请求体中的匹配器所匹配的请求（[清除与重置](clearing-and-resetting.md)） |
| 重置 | `PUT /mockserver/reset` | 删除所有期望和已记录的请求 |
| Lint | `PUT /mockserver/lint` | 报告永远无法匹配的期望，与 `mock-server lint` 相同 |

## 运行服务器

| 操作 | 请求 | 作用 |
| --- | --- | --- |
| 状态 | `PUT /mockserver/status` | `200`，附带版本和已绑定的端口 |
| 就绪 | `GET /mockserver/ready` | 初始化器运行完毕后返回 `200` 和 `{"status":"READY"}`，之前返回 `503` |
| 绑定 | `PUT /mockserver/bind` | 监听更多端口 |
| 配置 | `GET`、`PUT /mockserver/configuration` | 在服务器运行时读取或修改配置（[配置](configuration.md)） |
| 生效配置 | `GET /mockserver/config` | 每个属性及其取值和来源（[配置](configuration.md)） |
| 指标 | `GET /mockserver/metrics` | Prometheus 文本，需启用 [`metricsEnabled`](configuration.md)；`PUT /mockserver/retrieve?type=METRICS` 给出相同的计数（[可观测性](observability.md)） |
| 仪表盘 | `GET /mockserver/dashboard` | 内置于二进制文件的 Web 仪表盘（[仪表盘](dashboard.md)） |
| 停止 | `PUT /mockserver/stop` | 关闭监听器；处理中的请求最多可在 [`stopDrainMillis`](configuration.md) 内完成 |

## 更多操作

这些操作各有自己的页面，其路径也在 OpenAPI 文档中：

| 领域 | 路径 | 页面 |
| --- | --- | --- |
| gRPC | `/mockserver/grpc/*` | [gRPC](grpc.md) |
| AsyncAPI 代理 | `/mockserver/asyncapi` | [AsyncAPI](asyncapi.md) |
| 混沌 | `/mockserver/serviceChaos`、`/mockserver/tcpChaos`、`/mockserver/grpcChaos` | [混沌测试](chaos-testing.md) |
| CRUD 数据存储 | `/mockserver/crud` | [CRUD 数据存储](crud-data-store.md) |
| 文件存储 | `/mockserver/files/*` | [文件存储](../../../guide/file-storage.md) |
| 时钟 | `/mockserver/clock` | [时钟控制](clock-control.md) |
| 漂移 | `/mockserver/drift` | [漂移检测](../../../guide/drift-detection.md) |
| 场景 | `/mockserver/scenario` | [有状态场景](stateful-scenarios.md) |
| MCP | `/mockserver/mcp` | [MCP 设置](mcp-setup.md) |

除 HTTP/1.1 外，同一个端口还支持 HTTP/2、TLS 和二进制协议；HTTP/3（[`http3Port`](configuration.md)）和
DNS（[`dnsEnabled`](configuration.md)）各有自己的端口。服务器应答的操作列在 `src/control.rs`（`OPERATIONS`）中；
`docs/coverage.md` 和 [`docs/divergences.md`](../../../divergences.md) 说明哪些行为仍在完善。

类回调（`httpResponseClassCallback`、`httpForwardClassCallback`）指定一个类名，服务器会在其
[回调插件](../../../callback-plugins.md)中查找该类。
