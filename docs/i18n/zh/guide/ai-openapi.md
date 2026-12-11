# 面向 AI 的 OpenAPI

<!-- languages:begin -->
[English](../../../guide/ai-openapi.md) · [Русский](../../ru/guide/ai-openapi.md) · **中文** · [Español](../../es/guide/ai-openapi.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-openapi.md: 3626a5f48c4b -->

并非所有 AI 工具都支持 MCP。对于不支持的工具，例如自定义 GPT 或不支持工具调用的聊天助手，服务器用一份 OpenAPI 3 文档描述自己的 REST API：把这份文档交给工具，它就能写出正确的控制面调用。本页讲的是服务器自身的 API；若要对照*你的*服务的 OpenAPI 契约检查*该服务*，请参阅[用 AI 做契约验证](ai-verification.md)。

## 获取文档

每个运行中的服务器都在 `/mockserver/openapi.yaml` 提供其 REST API 的文档：

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n '1,7p'
```

```text
openapi: 3.0.0
servers:
  - url: 'http://localhost:1080/'
  - url: 'https://localhost:1080/'
info:
  title: MockServer API
  version: 9.2.0
```

它描述了 `/mockserver/` 下的 84 个路径：期望、验证、检索、清除，以及控制面的其余部分（[API 参考](api.md)列出了它们）。同一个文件也在本仓库中，位于 [`spec/mockserver/mockserver-openapi.yaml`](../../../../spec/mockserver/mockserver-openapi.yaml)，因此无需运行服务器也能把它交给工具。请先保存下来，供后面的步骤使用：

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-openapi.yaml
```

文档中列出的 `servers` 是 `localhost:1080`；如果你的服务器在其他地址，请告诉工具，或修改该条目。

## 交给聊天助手

无法调用工具的助手也可以写出调用，由你来执行。附上文档（或粘贴进去），然后用 API 的说法提出需求：

> 根据附上的 mock-server REST API 的 OpenAPI 文档，写一条 curl 命令，让服务器对 POST /inventory/42/reservations 返回 201，响应体为 JSON {"reservationId": "r-1"}。

助手会给出一条对 `PUT /mockserver/expectation` 的调用，你在自己的服务器上执行即可。这份文档约 330 KB；上下文窗口较小的助手，只截取你需要的路径会效果更好。

## 做成 ChatGPT action

自定义 GPT 可以通过由该文档构建的 **action**（操作）自行调用 API：

1. 在 ChatGPT 中打开 **My GPTs**，再点 **Create a GPT**，在 **Configure** 标签页选择 **Create new action**。
2. 将文档粘贴到 **Schema**。
3. 将服务器 URL 设为从互联网可访问你的服务器的地址。ChatGPT 从它自己的服务器调用 action，所以 `localhost` 不行：请使用隧道，或使用部署在 ChatGPT 能访问到的位置的服务器。
4. 将 **Authentication** 设为 **None**，或在开启[控制面认证](../../../guide/control-plane-auth.md)时设为服务器所要求的方式。
5. 保存。现在 GPT 可以根据你的要求创建期望、验证请求并重置服务器。

> [!WARNING]
> action 需要控制面可从互联网访问，而任何能访问它的人都可以修改你的模拟。暴露之前请先开启控制面认证，或者改在 localhost 上使用 [MCP 端点](../../../guide/mcp-setup.md)。

## MCP 还是 OpenAPI

| | MCP | OpenAPI 文档 |
| --- | --- | --- |
| 谁发起调用 | 助手，通过服务器的工具 | 你，或 ChatGPT action |
| 实时状态 | 助手把期望、请求和日志作为资源读取 | 只能通过调用检索端点 |
| 结果 | 返回给助手，由它据此行动 | 你执行调用并把结果反馈给助手 |
| 更高层的帮助 | 对未匹配的解释、修复建议、契约测试、LLM 夹具 | 纯粹的 REST API |
| 设置 | 一次，在助手的配置中 | 每次对话一次，或一个 action |
| 适用于 | Claude Code、Cursor、Windsurf、Cline、Continue、OpenCode、MCP 客户端库 | 任何能读取文件的助手 |

助手支持 [MCP](../../../guide/mcp-setup.md) 时请使用 MCP；这份文档是为不支持 MCP 的助手准备的入口。
