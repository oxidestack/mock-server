# IDE 扩展

<!-- languages:begin -->
[English](../../../guide/ide-extensions.md) · [Русский](../../ru/guide/ide-extensions.md) · **中文** · [Español](../../es/guide/ide-extensions.md)
<!-- languages:end -->
<!-- translation of docs/guide/ide-extensions.md: a06bbd9172ae -->

两个编辑器扩展让你无需离开 IDE 就能操作正在运行的服务器：一个面向 VS Code 及基于它的编辑器，一个面向 IntelliJ IDEA 和其他 JetBrains IDE。它们在你输入时检查期望（expectation）文件，把期望发送到服务器，在面板中显示仪表盘，并把记录下来的流量转换为期望文件。它们通过服务器的 REST API 与之通信，因此只要指向本服务器，就能与之配合工作。

| IDE | 扩展 | 获取位置 |
| --- | --- | --- |
| VS Code 1.80 或更高版本，以及 Cursor、Theia、Gitpod 和其他 Open VSX 编辑器 | `mockserver.mockserver` | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mockserver.mockserver)、[Open VSX](https://open-vsx.org/extension/mockserver/mockserver) |
| IntelliJ IDEA 以及基于 IntelliJ Platform 2024.3（构建号 243）或更高版本的其他 JetBrains IDE | `com.mock-server.mockserver` | JetBrains Marketplace，在 IDE 中：**Settings > Plugins > Marketplace** |

```mermaid
flowchart LR
    accTitle: IDE 扩展通过 REST API 驱动正在运行的 mock-server
    F["编辑器中的 inventory.mockserver.json"] -->|加载| E[IDE 扩展]
    E -->|PUT /mockserver/expectation| M[端口 1080 上的 mock-server]
    M -->|已记录的期望| E
    E -->|保存| R["recorded.mockserver.json"]
    M -->|/mockserver/dashboard| P[IDE 中的仪表盘面板]
```

## 让扩展指向本服务器

两个扩展都可以替你启动服务器，但默认启动的并不是本服务器：它们的 Docker 命令运行另一个镜像，不使用 Docker 的命令则下载一个 Java 包。请改用以下两种方式之一：

- **让扩展运行本镜像。** 把它的 **Docker image** 设置为 `quay.io/oxidestack/mock-server:9.2.1`，并使用它的 *Start (Docker)* 命令。必须已安装 Docker。
- **自己启动服务器**（[运行服务器](../../../guide/running.md)），用镜像或二进制文件均可，然后把扩展的 **Port** 设为它监听的端口，默认是 `1080`。扩展的其他命令随后就作用于它。

两个扩展的 *Start (binary, no Docker)* 命令在这里没有用处：不存在供它下载的本服务器的包，它也无法启动你自己构建或下载的二进制文件。

仪表盘面板需要内置仪表盘的服务器：镜像和已发布的二进制文件带有仪表盘；不带 `make dashboard` 从源码构建的二进制文件在 `/mockserver/dashboard` 上返回 `404`（[仪表盘](dashboard.md)）。

## 借助补全和检查编写期望

把期望文件命名为 `*.mockserver.json` 或 `*.mockserver.jsonc`，例如 `inventory.mockserver.json`。两个扩展都会依据自身携带的期望模式校验这类文件：字段在你输入时补全，模式不允许的字段会被加下划线并给出原因，鼠标悬停在字段上会显示它的作用。该模式描述的是本服务器读取的同一种期望 JSON（[API 参考](api.md)）。

在 VS Code 中，三个代码片段可在任何 `.json` 或 `.jsonc` 文件中展开：输入前缀并按 `Tab`。

| 前缀 | 插入 |
| --- | --- |
| `mockserver-expectation` | 以响应作答的期望 |
| `mockserver-forward` | 转发请求的期望 |
| `mockserver-verify` | 一个验证 |

一个可直接加载的库存服务文件：

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

*Load Expectations Into Running Server*（在 VS Code 中也是文件上方的 CodeLens 按钮）把它发送到服务器，效果与 `PUT /mockserver/expectation` 相同。*Verify Declared Requests Were Received* 检查服务器是否收到了该文件的期望所匹配的请求，*Delete Expectations From Running Server* 则把它们再次删除。

## 把记录的流量变成期望

当服务器代理一个真实服务时（[记录与重放](../../../guide/record-and-replay.md)），*Save Recorded Expectations* 会取回它记录的内容，保存为 `*.mockserver.json` 文件，或保存为可粘贴到测试中的 Java 代码。它发送的请求如下：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=json"
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

*Generate Expectations From OpenAPI Spec* 从规范文件创建期望，并一步完成加载（[OpenAPI 与 WSDL](../../../guide/openapi.md)）。

## 在两次运行之间重置服务器

*Reset*（在 VS Code 中为 *Reset (Clear Expectations & Logs)*）清除所有期望和所有已记录的请求，与下面的请求效果相同：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

## VS Code

从扩展视图安装该扩展（搜索它的名称 `mockserver.mockserver`），或在终端中安装：

```sh
code --install-extension mockserver.mockserver
```

它在活动栏（Activity Bar）中的侧边面板汇集了所有命令；状态栏项显示服务器是否有应答，并打开常用命令的菜单。每个命令也都在命令面板（Command Palette）中，位于扩展名称之下：

| 命令 | 作用 |
| --- | --- |
| *Start (Docker)*, *Stop* | 在配置的端口上运行和停止配置的镜像 |
| *Start (binary, no Docker)*, *Stop (binary)* | 启动和停止下载的 Java 包，而不是本服务器 |
| *Open Dashboard*, *Open Dashboard in Browser* | [仪表盘](dashboard.md)，停靠在底部面板或在浏览器中打开 |
| *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server* | 作用于已打开的 `*.mockserver.json` 文件中的期望 |
| *Diff Expectations Against Live Server* | 把已打开的文件与服务器持有的期望进行比较 |
| *Save Recorded Expectations (JSON or Java)* | 保存服务器在代理时记录的内容 |
| *Generate Expectations From OpenAPI Spec* | 从规范创建并加载期望 |
| *Send Test Request* | 发送已打开的 `*.mockserver-request.json` 文件中描述的请求并显示响应 |
| *View Request Log* | 在输出面板中显示服务器的日志 |
| *Show Drift Report*, *Show Drift as Diagnostics* | 期望与真实服务之间的[偏差](../../../guide/drift-detection.md)，以报告形式或在文件上加标记 |
| *Find Requests by Trace*, *View Trace in Backend (Jaeger/Tempo)* | 带有追踪 ID 的请求，以及该追踪在你的追踪后端中的视图 |
| *Reset (Clear Expectations & Logs)* | `PUT /mockserver/reset` |
| *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* | 服务器上的 [WASM 规则](../../../guide/wasm-rules.md) |
| *Open Debugger (Breakpoints)*, *Add Breakpoint Matcher*, *Clear All Breakpoints* | [交互式断点](interactive-breakpoints.md) |
| *Show Chaos Experiment Status*, *Stop Chaos Experiment* | 正在运行的[混沌实验](chaos-testing.md) |
| *Run OpenAPI Contract Test* | 针对规范的[契约测试](contract-testing.md) |
| *Show Agent-Run Call Graph* | AI 代理通过服务器发出的调用（[AI 流量检查](ai-traffic-inspection.md)） |

设置，位于 **Settings > Extensions**：

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `mockserver.dockerImage` | 空：扩展自带的默认镜像 | *Start (Docker)* 运行的镜像；设为 `quay.io/oxidestack/mock-server:9.2.1` |
| `mockserver.containerName` | `mockserver-vscode` | 它启动的容器的名称 |
| `mockserver.port` | `1080` | 服务器的主机端口：它启动的那个，或你自己启动的那个 |
| `mockserver.traceUrlTemplate` | 空 | 带 `{traceId}` 的追踪后端 URL，例如 `http://localhost:16686/trace/{traceId}` |
| `mockserver.binaryPath`, `mockserver.binaryVersion` | 空 | *Start (binary, no Docker)* 使用的 Java 包；与本服务器无关 |

## JetBrains IDE

从 **Settings > Plugins > Marketplace** 安装该插件并重启 IDE。它在底部面板中的工具窗口显示服务器是否有应答，包含一个 **Port** 字段，并为每个操作提供一个按钮；同样的操作也在菜单栏的 **Tools** 下。

| 分组 | 操作 |
| --- | --- |
| 服务器 | *Start (Docker)*；*Start (binary, no Docker)* 和 *Stop (binary)*，它们启动的是 Java 包，而不是本服务器；*Reset* |
| 仪表盘 | 在浏览器中 *Open Dashboard*，或 *in IDE* 作为工具窗口打开 |
| 编辑器操作 | *Load Expectations Into Running Server*、*Verify Declared Requests Were Received*、*Delete Expectations From Running Server*、*Save Recorded Expectations*（JSON 或 Java）、*Generate Expectations From OpenAPI Spec*、*Send Test Request*、*Show Drift Report*、*Find Requests by Trace*、*View Trace in Backend* |
| WASM | *Upload WASM Module*、*List WASM Modules*、*Test WASM Rule* |
| 高级 | *Run Contract Test*、*Chaos Experiment* |

设置，位于 **Settings > Tools**：**Docker image**（设为 `quay.io/oxidestack/mock-server:9.2.1`）、**Container name**、**Port**（`1080`，也可在工具窗口中编辑）以及 Java 包的 **Binary bundle path**，本服务器不使用它。
