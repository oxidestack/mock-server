# AI 与 MCP

<!-- languages:begin -->
[English](../../../guide/ai-overview.md) · [Русский](../../ru/guide/ai-overview.md) · **中文** · [Español](../../es/guide/ai-overview.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-overview.md: 5c262350302f -->

mock-server 从三个方面与 AI 结合。AI 编程助手可以通过 Model Context Protocol（MCP）替你操作服务器；服务器可以替代你自己的代码所调用的 AI 服务；它还可以位于智能体（agent）与其模型提供商之间，记录并度量智能体发出的内容。每一方面都可以单独使用，与其他功能共用同一个端口，无需安装任何东西。

```mermaid
flowchart TD
    accTitle: mock-server 与 AI 协作的三种方式
    accDescr: 助手通过 MCP 操作 mock-server；mock-server 以伪造的 LLM、MCP 服务器或 A2A 智能体的身份回应你的代码；它还会记录智能体发往提供商的真实流量。
    A[AI 编程助手] -->|POST /mockserver/mcp| M[mock-server]
    C[你的应用或智能体] -->|POST /v1/chat/completions| M
    M -->|模拟的响应| C
    M -.->|转发并记录| P[真实的 LLM 提供商]
```

## 让助手操作服务器

Claude Code、Cursor、Windsurf、Cline、Continue 和 OpenCode 连接到端点 `/mockserver/mcp`，之后你用自己的话提出要求，它们就能创建期望、验证请求并解释失败原因。

| 想要 | 阅读 |
| --- | --- |
| 将助手连接到服务器 | [MCP 设置](../../../guide/mcp-setup.md) |
| 查阅该端点提供的所有工具、提示词和资源 | [MCP 工具](../../../guide/mcp-tools.md) |
| 让它查明调用为何失败或请求为何未匹配 | [用 AI 调试](ai-debugging.md) |
| 让它对照 OpenAPI 契约检查流量或正在运行的服务 | [用 AI 做契约验证](ai-verification.md) |
| 在不使用 MCP 的助手中，通过 REST API 的 OpenAPI 文档使用服务器 | [面向 AI 的 OpenAPI](ai-openapi.md) |

## 模拟 AI 服务

你的测试不应依赖模型的状态、价格或速率限制。服务器以各提供商自己的格式作答，包括流式响应、工具调用和错误，并扮演智能体协议的另一端。

| 想要 | 阅读 |
| --- | --- |
| 以 OpenAI、Anthropic、Gemini、Bedrock、Azure OpenAI、Ollama 等提供商的身份作答 | [LLM 响应模拟](../../../guide/llm-response-mocking.md) |
| 充当你的应用所连接的 MCP 服务器或 A2A 智能体 | [MCP 与 A2A 模拟](ai-protocol-mocking.md) |

## 观察并度量智能体

把服务器放在提供商前面，智能体交换的每一条提示词、工具调用、流式响应和 token 计数都会被记录下来，可以在仪表盘中查看，也可以在测试中回放。

| 想要 | 阅读 |
| --- | --- |
| 让智能体的调用经过服务器、查看这些调用并离线回放 | [检查智能体流量](ai-traffic-inspection.md) |
| 在已记录的内容中找出重复的 token、确定性的工具调用和重试 | [智能体优化](ai-optimisation.md) |

## 组合使用

三个方面共用一个服务器，以及同一个期望和已记录请求的存储，因此可以组合起来。典型的流程：把智能体与其提供商的真实对话记录一次，保存为夹具（fixture），在 CI 中无需密钥、无需网络地回放，再让助手围绕它编写期望和验证。

```mermaid
sequenceDiagram
    accTitle: 记录智能体一次，然后在 CI 中回放
    participant D as 开发者
    participant M as mock-server
    participant P as LLM 提供商
    D->>M: 让智能体经过服务器运行
    M->>P: 转发每次调用
    P-->>M: 真实响应，被记录
    D->>M: record_llm_fixtures
    M-->>D: 一个夹具文件，密钥已脱敏
    Note over D,M: 在 CI 中
    D->>M: load_expectations_from_file
    M-->>D: 已记录的响应，无需提供商
```

[检查智能体流量](ai-traffic-inspection.md)逐步讲解了这个流程。

## 向助手介绍服务器

通过 MCP 连接的助手无需任何说明：端点对 `initialize` 的应答中带有说明，指出该用哪个工具做什么，每个工具也会描述自己的参数。对于不使用 MCP 的助手，请把 REST API 的 OpenAPI 文档交给它（[面向 AI 的 OpenAPI](ai-openapi.md)）。本文档站点不发布 `llms.txt` 索引。
