# Postman 与 Bruno

<!-- languages:begin -->
[English](../../../guide/api-collections.md) · [Русский](../../ru/guide/api-collections.md) · **中文** · [Español](../../es/guide/api-collections.md)
<!-- languages:end -->
<!-- translation of docs/guide/api-collections.md: f9dd45a42103 -->

[Postman](https://www.postman.com/) 和 [Bruno](https://www.usebruno.com/) 可以手动操作 mock-server 的控制面：从一个集合（collection）中，一次发一个请求，创建期望、验证请求、查看已记录的流量、注入混沌、逐步推进场景并重置服务器。本页为你提供这样一个集合，也展示反方向：把你的期望导出为一个集合，其中是它们所响应的那些请求。

## 控制面集合

### 来自服务器的 OpenAPI 文档

服务器用 OpenAPI 文档描述自己的 API，并提供该文档：

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-api.yaml
```

两个工具都能由它生成集合，每个端点对应一个请求，带有参数和示例请求体：

- **Postman**：**Import**，然后选择 `mock-server-api.yaml`。
- **Bruno**：**Import Collection**，选择 *OpenAPI V3 Spec*，再选择该文件。

文档中把 `http://localhost:1080/` 作为服务器；若要访问其他位置的服务器，请修改集合的基础 URL。[API 参考](api.md)解释了每个端点，同一份文档也在本仓库的 `spec/mockserver/mockserver-openapi.yaml`。

### 现成的集合

由同一份文档生成的集合，每个请求都带有示例请求体和说明，位于 GitHub 上的 `mock-server/mockserver-monorepo` 仓库：

- Postman：[`examples/postman`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/postman) 中的集合文件。下载后在 Postman 中 **Import**。其集合变量 `baseUrl` 为 `http://localhost:1080`。
- Bruno：[`examples/bruno`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno)，是一个由普通 `.bru` 文件组成的文件夹，可以与测试一起放在 git 中，无需账号。克隆仓库，在 Bruno 中选择 **Open Collection** 并选中该文件夹，再选择 **Local** 环境，其 `baseUrl` 为 `http://localhost:1080`。

其中的请求按领域组织在各个文件夹中：

| 文件夹 | 请求 |
| --- | --- |
| expectation | 由 JSON、OpenAPI 或 Swagger 文档、WSDL 创建期望；根据未匹配的请求给出期望建议 |
| verify | 验证一个请求或一个序列；逐字段比较两个请求 |
| control | 清除、重置、检索、状态、绑定端口、配置、时钟、运行模式、cassette、回放、断点 |
| troubleshooting | 逐个期望说明请求为何未匹配 |
| chaos | 服务、TCP 和 gRPC 混沌（可在运行中修改），以及定时实验 |
| scenario | 列出、读取、设置和触发有状态场景的状态 |
| drift | 读取和清除已记录的漂移 |
| files, crud, import | 文件存储、CRUD 数据存储、HAR 与 Postman 导入 |
| oidc, saml, scim, asyncapi, grpc, wasm, pact | OIDC 提供者、SAML、SCIM、AsyncAPI 代理、gRPC 描述符与健康检查、WASM 规则、Pact 导出与验证 |
| loadgen, slo, contract, llm, mcp, cluster, metrics, audit | 负载注入、SLO、契约测试、LLM 与 MCP 模拟、集群、指标、审计日志 |

每个请求得到的是该服务器的响应，本指南中对应功能的页面对其有说明。

## 首次运行

启动服务器：

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

然后依次发送第一个测试会用到的请求；这里用 `curl` 表示，在现成的集合中它们分别是 **expectation → create expectation**、**verify → verify a request has been received**、**control → retrieve recorded requests** 和 **control → clears all expectations and recorded requests**：

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -s http://localhost:1080/inventory/42
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1 }
}'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"
curl -s -X PUT http://localhost:1080/mockserver/clear
```

## 把你的模拟导出为集合

反过来，服务器可以把当前生效的期望写成一个集合：每个期望对应一个请求，即其匹配器所描述的请求，目标为 `{{baseUrl}}`。把它交给想试用被模拟 API 而不必阅读期望的人：

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=POSTMAN" -o inventory.postman_collection.json
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=BRUNO" -o inventory-bruno.zip
```

Postman 格式是 2.1 版集合；Bruno 格式是集合文件夹的 zip 压缩包，包含一个 `local` 环境，每个请求对应一个 `.bru` 文件（`get-inventory-42.bru`）。匹配器的细节，例如取反的值或针对请求体的正则表达式，不会带入请求中。`format=OPENAPI` 则把同样的期望写成一份 OpenAPI 文档。
