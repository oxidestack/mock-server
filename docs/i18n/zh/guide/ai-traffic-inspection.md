# 检查智能体流量

<!-- languages:begin -->
[English](../../../guide/ai-traffic-inspection.md) · [Русский](../../ru/guide/ai-traffic-inspection.md) · **中文** · [Español](../../es/guide/ai-traffic-inspection.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-traffic-inspection.md: 67d515eed888 -->

AI 编程智能体，或你自己构建的智能体，通过 HTTPS 与它的模型提供商和 MCP 服务器通信，而你对此一无所知：看不到它真正发送的提示词、它提供的工具，也看不到它花掉的 token。把服务器作为 HTTPS 代理放在智能体与提供商之间，每一次交互都会被记录下来，包括流式响应，而且无需修改智能体的代码。之后你可以在仪表盘中阅读这些对话，导出它们，并把它们变成在测试中回放提供商的夹具（fixture）。

```mermaid
sequenceDiagram
    accTitle: 智能体经由服务器调用其提供商
    participant A as 智能体
    participant M as mock-server
    participant P as api.anthropic.com
    A->>M: CONNECT api.anthropic.com:443
    Note over A,M: 使用由服务器 CA 签发的证书进行 TLS
    A->>M: POST /v1/messages
    M->>P: POST /v1/messages
    P-->>M: 流式响应
    M-->>A: 每个事件到达时即转发
    Note over M: 这次交互被记录
```

服务器通过为每个主机出示由它自己的证书颁发机构（CA）签发的证书，来解密它所代理的流量。智能体必须信任该 CA；剩下的就是设置代理。

## 启动服务器

任何服务器都可以作为代理，与它的模拟共用同一个端口。使用 `--proxy-setup` 启动它，这样它会为本机生成一个专属的 CA：

```sh
docker run -d --rm --name mock-server -p 1080:1080 quay.io/oxidestack/mock-server:9.3.0 --proxy-setup
```

或者使用由本仓库构建的二进制文件（[安装](installation.md)）：

```sh
target/release/mock-server run -p 1080 --proxy-setup
```

当它的状态接口有响应时，就绪了：

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

[运行服务器](running.md)介绍了其他运行方式，包括在 Kubernetes 中以及从测试中运行。

## 信任它的证书颁发机构

向服务器索取它的 CA 以及使用该 CA 的设置。以纯文本形式，可直接粘贴：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration -H 'Accept: text/plain'
```

```text
MockServer proxy setup
======================
CA certificate: /work/mockserver-ca.pem
HTTPS proxy:    http://localhost:1080

export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem

Note: containerised clients must replace "localhost" with a host reachable from the container (e.g. host.docker.internal).
```

这里服务器运行在 `/work`：它在启动时把 CA 写入工作目录中的 `mockserver-ca.pem`，在日志中记录写入位置，并打印同样的内容。以 JSON 形式，该端点给出 `caCertificatePath`、`caCertificatePem`（证书本身）、`httpsProxy`、`environmentVariables`（分别针对 `unix` 和 `powershell`）、`usingDefaultCa`，以及在使用默认 CA 期间的 `warning`。在容器中，请从 JSON 中取得证书，因为镜像中没有可用来复制文件的 shell：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

> [!CAUTION]
> 如果不使用 `--proxy-setup`，服务器会使用默认 CA，其私钥是公开的。这样一来，任何能访问该代理的人都可以向信任该 CA 的客户端冒充任何 HTTPS 站点。仅在你自己的机器上、并且端口对其他人关闭时才使用默认 CA；`usingDefaultCa` 会说明当前使用的是哪个 CA。[TLS](tls.md) 完整介绍了 CA 以及如何把它加入信任库。

## 让你的智能体经过它

有两种接入方式：

- **通过代理。** 在智能体的环境中设置 `HTTPS_PROXY` 和 CA。对任何智能体都适用，无需修改代码，调用仍会到达真实的提供商，因此你记录的是真实流量。
- **通过基础 URL。** 在 SDK 允许设置基础 URL 的地方，把它指向 `http://localhost:1080`。对服务器使用普通 HTTP，不需要 CA。服务器代替提供商作答：从模拟中应答（[LLM 响应模拟](llm-response-mocking.md)），或通过转发期望转发给提供商。

### Claude Code 和 OpenCode

两者都是 Node.js 程序：它们遵循 `HTTPS_PROXY`，而 `NODE_EXTRA_CA_CERTS` 会把该 CA 加入 Node.js 已经信任的 CA 中。使用服务器打印的路径：

```sh
export HTTPS_PROXY=http://localhost:1080
export NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem
claude        # or: opencode
```

现在，每一次对 `api.anthropic.com`（或 OpenCode 所用的提供商）以及基于 HTTP 的 MCP 服务器的调用，都会经过服务器。流式响应会逐个事件地传递下去，因此智能体的响应速度和以前一样。把这两条 export 放进 shell 配置文件即可长期保留。

### Python SDK、LangChain 和 LangGraph

Anthropic 和 OpenAI 的 Python SDK 使用 `httpx`，它遵循 `HTTPS_PROXY` 和 `SSL_CERT_FILE`；`requests` 读取 `REQUESTS_CA_BUNDLE`：

```sh
export HTTPS_PROXY=http://localhost:1080
export SSL_CERT_FILE=/work/mockserver-ca.pem
export REQUESTS_CA_BUNDLE=/work/mockserver-ca.pem
```

LangChain、LangGraph 和其他 Python 框架底层使用这些 SDK，所以设置环境变量就够了。你自己构建的客户端则直接接收代理和 CA：

```python
import anthropic
import httpx

client = anthropic.Anthropic(
    http_client=httpx.Client(proxy="http://localhost:1080", verify="/work/mockserver-ca.pem"),
)
```

`openai.OpenAI(http_client=httpx.Client(...))` 接收同样的客户端。

### LlamaIndex

LlamaIndex 从 `Settings` 获取模型。给它一个基础 URL 为该服务器的模型：

```python
from llama_index.core import Settings
from llama_index.llms.openai import OpenAI

Settings.llm = OpenAI(model="gpt-4o", api_base="http://localhost:1080/v1", api_key="sk-test")
```

或者在进程启动前设置 `OPENAI_BASE_URL=http://localhost:1080/v1`。对于 Anthropic 的模型（`llama_index.llms.anthropic`），基础 URL 是 `http://localhost:1080`。被模拟的提供商不会检查密钥。

### OpenAI Agents SDK

`set_default_openai_client` 会替换所有智能体使用的客户端：

```python
from openai import AsyncOpenAI
from agents import Agent, Runner, set_default_openai_client

set_default_openai_client(AsyncOpenAI(base_url="http://localhost:1080/v1", api_key="sk-test"))

agent = Agent(name="stock-assistant", instructions="Answer in one sentence.", model="gpt-4o")
result = await Runner.run(agent, "How many of item 42 are in stock?")
```

`OPENAI_BASE_URL` 在这里同样有效，通过底层的 `openai` 库起作用。

### MCP 服务器

通过 HTTP 或 Streamable HTTP 访问的 MCP 服务器，会像其他任何 HTTPS 调用一样被记录。通过 **stdio** 访问的则不行：它通过本地进程的管道与智能体通信，没有可拦截的网络流量。要看到 MCP 流量，请使用说 HTTP 的服务器。

## 阅读对话

位于 `http://localhost:1080/mockserver/dashboard` 的仪表盘显示已记录的内容（[仪表盘](dashboard.md)）：

- **Traffic** 列出每个请求及其响应，无论是模拟的还是转发的。选中一个即可打开详情。对于模型调用，详情上方的一栏显示提供商、模型、输入和输出 token、估算成本以及停止原因。
- 详情取决于调用的类型：

  | 调用 | 标签页 |
  | --- | --- |
  | Anthropic、OpenAI（Chat Completions 和 Responses）、Gemini 或 Ollama | **Messages**（系统提示词、消息、工具）、**Conversation**、流式响应的 **SSE Timeline**、对话期望生效期间的 **Scripted Turns**、**Raw JSON** |
  | MCP（带有 `jsonrpc` 字段的 JSON） | **MCP**（方法、id、参数、结果或错误）、**Raw JSON** |
  | 其他任何内容 | **Raw JSON** |

- **Conversation** 以聊天形式展示这次交互：系统提示词作为横幅，你的消息在左侧，模型的消息在右侧，每个工具调用和工具结果都在各自带标签的气泡中。
- **SSE Timeline** 列出流式响应的每个事件及其距第一个事件的时间，由此可看出流在哪里停滞，并显示这些事件拼成的消息。
- **Sessions** 把按会话隔离的对话的调用分到泳道中，每个会话一条（`stock-agent / agent-A`），每一轮一个标签。不属于任何会话的调用归在 **Unscoped requests** 下。泳道需要带有隔离键的对话期望（[`create_llm_conversation`](mcp-tools.md)）。
- **Library**，然后 **Export**，可以把已记录的请求或期望下载为服务器的 JSON、HAR、OpenAPI 3、Postman 2.1 集合或 Bruno 集合。

[智能体优化](ai-optimisation.md)读取同样的记录，查找成本和设计方面的问题，并把它们导出为评估和微调数据集。

## 导出流量

检索端点以相同的格式给出已记录的交互，供工具和脚本使用：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o traffic.har
```

| `format` | 得到的内容 |
| --- | --- |
| `JSON`（默认） | 服务器存储的交互，可重新加载或用 `jq` 处理 |
| `HAR` | HTTP Archive，供浏览器开发者工具和 HAR 查看器使用 |
| `OPENAPI` | 根据流量推断出的 OpenAPI 3 文档 |
| `POSTMAN` | Postman 2.1 集合，每个请求是一个条目，其响应作为示例 |
| `BRUNO` | Bruno 集合的 zip 压缩包：`.bru` 文件和 `bruno.json` |

`format` 不区分大小写，`type=ACTIVE_EXPECTATIONS` 会以相同的格式导出期望。流式响应在每种格式中都显示为可读文本。请求体中的请求匹配器可以缩小导出范围，这里缩小到发往某一个主机的调用：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{"headers": {"Host": ["api.anthropic.com"]}}'
```

## 无人值守运行

在 CI 中或远程机器上，同样的捕获可以作为脚本运行：启动服务器，等待它就绪，让智能体通过代理运行一次，收集流量，然后停止服务器，即使某一步失败也是如此。这个脚本以无界面方式运行 OpenCode；任何带有非交互模式的智能体都可以替换它。

```sh nocheck
#!/usr/bin/env bash
# capture.sh：让智能体经过 mock-server 运行，并保留它发送的内容。
# Usage: ./capture.sh "Which files in this repository define HTTP handlers?"
set -euo pipefail

PROMPT="${1:-Summarise the files in this directory.}"
OUT="${OUT:-./capture}"
PORT="${PORT:-1080}"
SERVER="${SERVER:-mock-server}"
mkdir -p "$OUT"

PID=""
stop() {
  if [ -n "$PID" ]; then
    curl -sf -X PUT "http://localhost:$PORT/mockserver/stop" >/dev/null 2>&1 || kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
}
trap stop EXIT

# 本机专属的 CA；记录也会随发生随写入一个 NDJSON 文件。
"$SERVER" run -p "$PORT" --proxy-setup -l WARN \
  -Dmockserver.persistRecordedRequestsToDisk=true \
  -Dmockserver.persistedRecordedRequestsPath="$OUT/recordedRequests.ndjson" \
  -Dmockserver.maxEventLogSizeInBytes=268435456 \
  -Dmockserver.maxSocketTimeoutInMillis=300000 \
  -Dmockserver.forwardProxyHttp2Upgrade=true \
  -Dmockserver.redactSecretsInLog=true \
  > "$OUT/server.log" 2>&1 &
PID=$!

until curl -sf -X PUT "http://localhost:$PORT/mockserver/status" >/dev/null; do sleep 1; done

curl -sf "http://localhost:$PORT/mockserver/proxyConfiguration" | jq -r .caCertificatePem > "$OUT/mock-server-ca.pem"

# 失败的运行也会留下可收集的流量。
HTTPS_PROXY="http://localhost:$PORT" HTTP_PROXY="http://localhost:$PORT" NODE_USE_ENV_PROXY=1 \
NODE_EXTRA_CA_CERTS="$OUT/mock-server-ca.pem" SSL_CERT_FILE="$OUT/mock-server-ca.pem" \
  opencode run "$PROMPT" || echo "the agent failed; collecting what it sent"

curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=JSON" -o "$OUT/capture.json"
curl -sf -X PUT "http://localhost:$PORT/mockserver/retrieve?type=REQUEST_RESPONSES&format=HAR" -o "$OUT/capture.har"
ls -l "$OUT"
```

它需要智能体、其提供商的密钥和网络，而示例检查三者都没有。它在 `capture/` 中留下的内容：

| 文件 | 写入时机 | 用途 |
| --- | --- | --- |
| `recordedRequests.ndjson` | 每次交互结束时，每行一个 JSON 对象 | 在崩溃、日志写满或导出失败后仍保留的记录；用 `jq` 处理 |
| `capture.json` | 结束时 | 重新加载、`jq`、夹具 |
| `capture.har` | 结束时 | 浏览器开发者工具和 HAR 查看器 |
| `server.log` | 全程，警告和错误 | 服务器或某次转发为何失败 |
| `mock-server-ca.pem` | 开始时 | 本次运行所信任的 CA |

脚本中的设置能让长时间运行保持完整：256 MB 的日志、为慢速响应设置的五分钟套接字超时、对支持 HTTP/2 的提供商使用 HTTP/2，以及日志中凭据的脱敏。

### 把归档加载回来

NDJSON 归档保存了每一次已记录的交互，无论是模拟的还是转发的，即使内存中的日志已经丢弃了旧记录（`maxLogEntries`、`maxEventLogSizeInBytes`）或服务器重启过（[持久化已记录的请求](configuration.md)）。导入它，这些交互就可以像刚记录下来一样再次被检索：

```sh nocheck
# the archive this server writes to (persistedRecordedRequestsPath)
curl -X PUT "http://localhost:1080/mockserver/import?format=recording&source=disk"

# or an archive file of your own
curl -X PUT "http://localhost:1080/mockserver/import?format=recording" --data-binary @capture/recordedRequests.ndjson
```

这些需要一个正在写入归档的服务器，而示例检查不会启动这样的服务器。每次导入都返回 `201` 以及它加载的交互数量。加载的交互不会再次写入归档，因此把同一个文件导入两次不会让归档变大。导入时会对密钥脱敏；`&redactSensitiveData=false` 会保留原值。

### 在远程机器上

在远程主机上通过 SSH 或作为 CI 步骤运行该脚本，事后把 `capture/` 复制回来。如果想在运行时查看，请通过 SSH 隧道访问服务器，`ssh -L 1080:localhost:1080 user@build-host`，并在你的机器上使用仪表盘或检索调用。

> [!CAUTION]
> 切勿把服务器的端口开放给你无法控制的网络：任何能访问它的人都可以读取已记录的流量、修改模拟，并通过它进行代理。请让它仅监听 `localhost` 或私有接口，并且在共享主机上始终使用 `--proxy-setup`。相关设置见[代理配置](configuration.md)。

## 流式响应

模型 API 以服务器发送事件（server-sent events）的形式流式返回其响应。服务器在每个事件到达的瞬间就把它传给智能体，并在记录中最多保留流的 256 KB。更长的流会被截断记录，并带有响应头 `x-mockserver-stream-truncated: true`；智能体仍然会收到完整的内容。

记录还会在仅用于日志的响应头 `x-mockserver-chunk-delays-ms` 和 `x-mockserver-chunk-sizes-bytes` 中保存每个数据块到达的时间及其字节数；这些响应头不会发给客户端，也不会出现在固件中。固件会在完成某个事件的数据块到达时重放该事件：一起到达的事件一起重放，分多段到达的事件则等待其最后一段。结束分块流或 HTTP/2 流的尾部字段（trailers）会转发给智能体，并记录为响应的 trailers；它们在仅用于日志的响应头之后发送。没有 `charset` 的流按 UTF-8 读取；使用服务器无法解码的内容编码的流，则按原始字节记录并重放。

当响应的 `Content-Type` 为 `text/event-stream`、`application/vnd.amazon.eventstream`（Bedrock）或 `application/x-ndjson`（Ollama）时，它会被流式传递。当提供商不发送其中任何一个时，由请求决定：`Accept: text/event-stream` 请求头、请求体中的 `"stream": true`，或 Gemini 的 `:streamGenerateContent` 调用。这适用于来自任何主机的每个被代理的响应，无论智能体与服务器之间使用 HTTP/1.1 还是 HTTP/2，也无论经由 `HTTPS_PROXY` 还是 SOCKS。其他响应，无论是否分块，仍照常整体收集。

| 属性 | 默认值 | 含义 |
| --- | --- | --- |
| [`streamingResponsesEnabled`](configuration.md) | `true` | 逐个事件地传递流 |
| [`maxStreamingCaptureBytes`](configuration.md) | `262144` | 记录流的多少内容 |
| [`streamIdleTimeoutSeconds`](configuration.md) | `60` | 流在两个事件之间可以暂停多久 |
| [`forwardProxyHttp2Upgrade`](configuration.md) | `false` | 对支持 HTTP/2 的提供商使用 HTTP/2 |

## 记录一次，在测试中回放

一段已记录的对话可以做成测试夹具：由服务器回放提供商的响应，无需密钥、无需网络、没有成本，而且每次得到相同的响应。

1. **记录。** 如上所述，让智能体通过服务器对真实提供商运行。
2. **保存。** 让你的助手保存它，或者自己调用 [`record_llm_fixtures`](mcp-tools.md)。夹具是由期望组成的 JSON 数组。流式响应会变成逐个事件回放的流式响应，事件间隔 50 毫秒；被截断记录的流会变成普通响应，并带有警告响应头。

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "requestPath": "/v1/messages" }
   ```

   `host` 把范围缩小到某个提供商，`redactBodyFields` 可以脱敏更多请求体字段。文件必须位于服务器的工作目录或其临时目录之内。
3. **审阅并提交。** 提交之前先查看该文件（见下文）。
4. **回放。** 加载夹具，为测试启动服务器：

   ```sh
   target/release/mock-server run -p 1080 --init ./fixtures/stock-agent.json
   ```

   （`initializationJsonPath` 是属性，`--init` 是它的命令行参数），或者用 [`load_expectations_from_file`](mcp-tools.md) 把它加载到运行中的服务器：

   ```json
   { "path": "/tmp/fixtures/stock-agent.json", "strict": true, "normalizeRequestBodyFields": ["metadata"] }
   ```

   启用 `strict` 后，没有任何已记录的交互能匹配的请求会得到 `599` 和一条指明路径的消息，而不是落到真实的提供商或得到 `404`，因此一个问到新内容的测试会大声失败。`normalizeRequestBodyFields` 会从已记录的请求体中去掉每次运行都会变化的字段（时间戳、请求 id）；每个请求体的其余部分随后可以匹配请求携带的任何其他内容。

**哪些内容会被脱敏。** `Authorization`、`x-api-key`、`api-key`、`Cookie`、`Set-Cookie` 和 `Proxy-Authorization` 的值在请求和响应中会变成 `***REDACTED***`。请求体保持原样，除非字段在 `redactBodyFields` 或 [`fixtureBodyRedactFields`](configuration.md) 中被指明。

> [!WARNING]
> 夹具会保留请求体中的一切内容。如果你的应用在请求体中发送了凭据（登录负载、OAuth 令牌响应），除非你指明了对应字段，否则它就会出现在夹具里。提交之前请先通读该文件。

每个已记录的请求都按记录时的样子进行匹配，包括它的请求头，其中的密钥值为 `***REDACTED***`。如果测试发送的请求头与记录时不同（真实的密钥、另一个 `Host`），请从夹具的 `httpRequest` 中删除这些请求头，或者只保留 `method`、`path` 和 `body`。

当提供商改变响应的结构时，夹具就会过时。[`detect_llm_drift`](mcp-tools.md) 会针对真实的提供商回放夹具，并报告出现、消失或类型变化的字段；它会调用提供商，所以应按计划运行，而不是每次提交都运行。

## 为请求生成桩

当某个请求没有匹配任何内容时，`PUT /mockserver/generateExpectation` 会为它建议一个期望。在未配置 LLM 时，建议来自请求的形态：与方法相称的状态码，以及一个小的 JSON 请求体：

<!-- example-env: OPENAI_API_KEY= ANTHROPIC_API_KEY= GEMINI_API_KEY= OLLAMA_HOST= -->

```bash
curl -s -X PUT http://localhost:1080/mockserver/generateExpectation -d '{
  "request": { "method": "POST", "path": "/inventory/42/reservations" },
  "preview": true
}' | jq '{confidence, explanation, response: .suggestions[0].httpResponse}'
```

```json
{
  "confidence": 0.5,
  "explanation": "Generated from request pattern (no LLM backend configured)",
  "response": {
    "statusCode": 201,
    "body": {
      "type": "STRING",
      "string": "{\"status\":\"ok\"}",
      "rawBytes": "eyJzdGF0dXMiOiJvayJ9",
      "contentType": "application/json; charset=utf-8"
    }
  }
}
```

| 字段 | 含义 | 默认值 |
| --- | --- | --- |
| `request` | 要为其建议期望的请求 | 必填 |
| `preview` | 只建议；`false` 则把建议作为期望添加 | `true` |
| `limit` | 建议的数量，最多 `5` | `1` |

如果通过 `llmProvider` 和 `llmApiKey`，或环境中的提供商密钥（`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 或 `OLLAMA_HOST`）配置了 LLM，服务器就会改为询问该模型，并把现有的期望作为该 API 风格的示例提供给它。这次调用会发往提供商并产生费用。它发送的提示词总是会先被脱敏，无论 `redactSecretsInLog` 如何设置：包括秘密请求头、查询参数和已配置的请求体字段、形似 JWT 的令牌、URL 中的凭据，以及 `key=value` 对。请求本身、日志和建议本身则保持原样。

## 比较两个请求

`PUT /mockserver/diff` 逐字段比较两个请求：某个测试昨天和今天发送的内容，或者期望想要的与实际到达的内容。

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42", "headers": { "Accept": ["application/json"] } },
  "actual": { "method": "GET", "path": "/inventory/42/", "headers": { "Accept": ["text/html"] } }
}'
```

```json
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/42/",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "text/html",
    "diffType" : "CHANGED",
    "expectedValue" : "application/json",
    "field" : "header.accept"
  } ]
}
```

每个差异是 `ADDED`（仅在 `actual` 中）、`REMOVED`（仅在 `expected` 中）或 `CHANGED`；一致的字段不会列出。比较的内容包括方法、路径、查询参数、请求头、cookie 和请求体。
