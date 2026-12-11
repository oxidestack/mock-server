# MCP 设置

<!-- languages:begin -->
[English](../../../guide/mcp-setup.md) · [Русский](../../ru/guide/mcp-setup.md) · **中文** · [Español](../../es/guide/mcp-setup.md)
<!-- languages:end -->
<!-- translation of docs/guide/mcp-setup.md: d9fd8993b6db -->

每个运行中的 mock-server 都在 `/mockserver/mcp` 提供 Model Context Protocol（MCP）端点，与模拟服务使用同一个端口。把你的 AI 编程助手连接到它一次，
之后只要你提出要求，助手就可以借助服务器自带的工具创建期望、验证请求并解释失败原因。本页将连接助手并检查它是否正常工作。

```mermaid
sequenceDiagram
    accTitle: 助手打开 MCP 会话并调用工具
    participant A as AI 助手
    participant M as mock-server
    A->>M: POST /mockserver/mcp initialize
    M-->>A: 200，Mcp-Session-Id 头
    A->>M: notifications/initialized
    M-->>A: 202 Accepted
    A->>M: tools/call create_expectation
    M-->>A: 200，期望的 id
```

## 启动服务器

任何运行服务器的方式都可以（[运行服务器](../../../guide/running.md)）；该端点默认开启：

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

提供给助手的地址是服务器的地址加上 `/mockserver/mcp`：

```text
http://localhost:1080/mockserver/mcp
```

如果服务器运行在别处、使用其他端口或位于 TLS 之后，请相应修改地址。该端点使用 MCP 的 **Streamable HTTP** 传输，助手把它称为 `http` 或 `streamable-http`。

## 连接你的助手

选择你的助手；每个文件中的服务器名称（这里是 `mock-server`）只是助手显示的标签。

### Claude Code

```sh
claude mcp add --transport http mock-server http://localhost:1080/mockserver/mcp
```

Claude Code 从下一次对话起就能找到服务器的工具。`claude mcp list` 会显示它是否已连接。

### Cursor

在项目中创建 `.cursor/mcp.json`，然后重启 Cursor：

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Windsurf

与 Cursor 相同的文件，位于 `.windsurf/mcp.json`；重启 Windsurf 以加载它。

### Cline

在 VS Code 中打开 Cline 面板，选择 **MCP Servers**，再选择 **Configure MCP Servers**，把服务器添加到打开的文件中。文件一保存，Cline 就会加载它：

```json
{
  "mcpServers": {
    "mock-server": {
      "type": "streamable-http",
      "url": "http://localhost:1080/mockserver/mcp"
    }
  }
}
```

### Continue

写入 `.continue/config.yaml`，然后重启 Continue：

```yaml
mcpServers:
  - name: mock-server
    type: streamable-http
    url: http://localhost:1080/mockserver/mcp
```

### OpenCode

写入 `opencode.json`；OpenCode 在下一次会话中连接：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mock-server": {
      "type": "remote",
      "url": "http://localhost:1080/mockserver/mcp",
      "enabled": true
    }
  }
}
```

### 你自己的智能体

任何 MCP 客户端库的连接方式都相同。使用 LangChain 的
[`langchain-mcp-adapters`](https://github.com/langchain-ai/langchain-mcp-adapters)，服务器的工具就成为 LangGraph 智能体的工具：

```python
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

client = MultiServerMCPClient({
    "mock-server": {
        "transport": "streamable_http",
        "url": "http://localhost:1080/mockserver/mcp",
    }
})

tools = await client.get_tools()
agent = create_react_agent(model, tools)
```

这样，智能体就可以模拟 API、让服务器切换到录制真实流量、把录制的内容转换成模拟，并验证你的代码发送了什么，中间不需要你编写任何客户端代码。

## 检查是否工作

对你的助手说：

> 在 mock-server 上创建一个模拟：对 GET /inventory/42 返回 200 和 JSON {"sku": "42", "inStock": 3}。

它会调用 [`create_expectation`](../../../guide/mcp-tools.md) 工具，服务器随即就会响应该请求。下面的代码块手动发出同样的调用，
这样即使没有连接助手，随后的请求也能找到期望：

<!-- example-setup
curl -s -D headers.txt -o /dev/null -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
-->

```bash
SESSION=$(grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //')
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_expectation","arguments":{
        "method":"GET","path":"/inventory/42",
        "responseBody":{"sku":"42","inStock":3},
        "responseHeaders":{"Content-Type":"application/json"}}}}'
```

现在请求能得到库存数量：

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 24

{"sku":"42","inStock":3}
```

如果助手说它没有这样的工具，说明它没有连接上：请检查地址、服务器是否在运行，以及助手的 MCP 日志。接下来可以尝试的提示词见 [用 AI 调试](ai-debugging.md)。

## 手动与端点交互

助手会替你完成这些；当你需要用脚本操作该端点，或想看看助手看到的内容时才需要它。一次会话分三步：

1. `initialize` 打开会话。响应带有 `Mcp-Session-Id` 头；之后的每条消息都要把它发回。
2. 通知 `notifications/initialized` 完成会话建立（`202 Accepted`）。在此之前，除 `ping` 外的所有方法都会被拒绝。
3. 然后是 `tools/list`、`tools/call`、`resources/*`、`prompts/*` 和 `sampling/createMessage`。

打开会话，并把它的 id 保存到文件中：

```bash
curl -s -D headers.txt -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
  | jq '.result | {protocolVersion, serverInfo}'
grep -i '^mcp-session-id:' headers.txt | tr -d '\r' | sed 's/^[^:]*: //' > session.txt
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
```

```text
{
  "protocolVersion": "2025-06-18",
  "serverInfo": {
    "name": "MockServer",
    "version": "9.2.0"
  }
}
```

列出工具：

```bash
curl -s -X POST http://localhost:1080/mockserver/mcp -H 'Content-Type: application/json' -H "Mcp-Session-Id: $(cat session.txt)" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq '.result.tools | length'
```

```text
46
```

用完后结束会话：

```bash
curl -i -X DELETE http://localhost:1080/mockserver/mcp -H "Mcp-Session-Id: $(cat session.txt)"
```

[MCP 工具](../../../guide/mcp-tools.md)展示了工具的结果如何返回。

## 端点的行为

| 项目 | 说明 |
| --- | --- |
| 地址 | 服务器监听的每个端口上的 `/mockserver/mcp`，支持 HTTP/1.1、HTTP/2 和 HTTP/3，明文或 TLS 均可 |
| 传输 | Streamable HTTP：`POST` 中的 JSON-RPC 2.0，以一个 JSON 响应体应答（没有事件流）；`GET` 返回 `405`；带会话 id 的 `DELETE` 结束会话 |
| 协议版本 | `2025-06-18`（最新）、`2025-03-26` 和 `2024-11-05`；服务器以客户端请求的版本应答，若请求的是其他版本则应答 `2025-06-18` |
| 工具结果 | 以 JSON 文本放在 `content` 中；从 `2025-06-18` 起，同时放在 `structuredContent` 中 |
| 会话 | 同时最多 100 个（再打开一个会淘汰最久未使用的）；空闲一小时的会话会过期。缺少会话 id 返回 `400`，未知或已过期的返回 `404`：请重新用 `initialize` 开始 |
| 批处理 | JSON 消息数组以应答数组回应；`initialize` 必须单独发送 |
| 服务器如何自称 | `serverInfo` 中为 `MockServer`，版本 `9.2.0` |
| 日志 | MCP 交互不会被记录为请求：它们绝不会出现在录制的请求或验证中 |

## 关闭或保护它

- **关闭：**把 [`mcpEnabled`](configuration.md) 设为 `false`（`MOCKSERVER_MCP_ENABLED=false`），此后 `/mockserver/mcp` 与其他路径一样由期望来处理。HTTP/3 无论如何都会应答 MCP。
- **认证：**开启[控制面认证](control-plane-auth.md)后，该端点要求与 REST API 相同的凭据（JWT、客户端证书或 OIDC）；没有凭据时返回 `401`。
- **授权：**开启控制面授权后，每个工具都需要一个角色：只读的工具（retrieve、verify、explain、lint、export）需要读取角色，其余的需要修改角色。调用者的角色不允许的工具会被拒绝，并返回 JSON-RPC 错误 `Forbidden for control plane`。
- **浏览器：**带有控制面 CORS 策略不允许的 `Origin` 的请求会被拒绝，返回 `403`。

有些工具会访问服务器之外：契约测试和弹性测试会向给定的地址发送请求，夹具工具会读写文件。只要服务器运行在共享机器上，就请把该端点限制在 localhost，或加以保护
（[用 AI 验证契约](ai-verification.md)）。

## 下一步

| 想要 | 阅读 |
| --- | --- |
| 查看所有工具、提示和资源及其参数 | [MCP 工具](../../../guide/mcp-tools.md) |
| 找出请求为何失败或未匹配 | [用 AI 调试](ai-debugging.md) |
| 对照 OpenAPI 契约检查流量或服务 | [用 AI 验证契约](ai-verification.md) |
| 通过服务器录制智能体的 LLM 流量 | [检查智能体流量](ai-traffic-inspection.md) |
| 不使用 MCP，从助手使用服务器 | [面向 AI 的 OpenAPI](ai-openapi.md) |
