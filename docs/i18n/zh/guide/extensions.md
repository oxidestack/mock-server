# 扩展服务器

<!-- languages:begin -->
[English](../../../guide/extensions.md) · [Русский](../../ru/guide/extensions.md) · **中文** · [Español](../../es/guide/extensions.md)
<!-- languages:end -->
<!-- translation of docs/guide/extensions.md: 498a310fd0da -->

有些测试环境需要没有任何期望能描述的行为：计算响应的代码、应用于所有流量的规则、你自己的操作。本页列出 mock-server 为扩展而加载的内容，以及基于 JVM 的服务器会以 Java 类放在类路径上的每一类扩展应该用什么来替代。mock-server 不运行 Java，因此不加载任何 Java 类。

```mermaid
flowchart TD
    accTitle: mock-server 为扩展而加载的内容
    S[mock-server 启动] --> P[callbackPlugins：.wasm、.so、.dylib、.dll 文件]
    S --> I[initializationJsonPath，来自插件的 initializationClass]
    S --> X{extensions 指明了某个类？}
    X -->|是| F[启动失败：找不到该类]
    X -->|否| R[服务器运行]
    R --> W[WASM 规则，在运行时上传]
```

## 服务器加载什么

| 目的 | 加载 | 页面 |
| --- | --- | --- |
| 用代码计算响应或要转发的请求 | **回调插件**：导出回调类的 WASM 模块或原生库，在 `callbackPlugins` 中指明 | [回调插件](../../../callback-plugins.md) |
| 用代码决定请求是否匹配，或修改匹配到的响应 | **WASM 规则**，通过 REST API 上传 | [WASM 规则](wasm-rules.md) |
| 在服务器启动时创建期望 | JSON 文件、OpenAPI 规范，或由回调插件导出的初始化器类 | [初始化期望](initializing-expectations.md) |

插件只在服务器启动时读取一次：`callbackPlugins`（`MOCKSERVER_CALLBACK_PLUGINS`）列出文件和目录，以 `:` 分隔。镜像把它设为 `/libs:/extensions`，因此挂载到任一目录的插件都会被加载。镜像是静态的，无法加载原生插件（`.so`、`.dylib`、`.dll`）；WASM 插件在其中可以使用，而二进制文件两种都能加载。

## Java 扩展会怎样

指明了 Java 扩展的配置会这样处理：

- **`extensions`** 列出扩展类。名称会在回调插件导出的扩展中查找；没有任何插件导出扩展，所以第一个名称就会使启动中止，进程以状态 `1` 退出：

  ```text
  org.mockserver.extension.ExtensionException: extension class com.example.AuditExtension could not be loaded, check it is on the classpath: java.lang.ClassNotFoundException: com.example.AuditExtension
  ```

  删除该属性，并按下面各节所述替换这个扩展。
- **`extensionScanning`** 在插件导出的扩展中查找扩展，一个也找不到，服务器的启动就和没有它时一样。
- 插件目录中的 **JAR**（包括 `/extensions`）会在 stderr 上被点名并跳过：

  ```text
  ignoring Java archive /extensions/audit.jar: mock-server does not load Java classes; callback plugins are .wasm, .so, .dylib or .dll files (docs/callback-plugins.md)
  ```

- 调节扩展的属性（`extensionStartTimeoutMillis`、`extensionAdminMaxInFlight`、`extensionAdminTimeoutMillis`、`extensionHelperMaxInFlight`、`extensionHelperTimeoutMillis`、`extensionDataPlaneMaxInFlight`、`extensionDataPlaneTimeoutMillis`、`extensionListenerQueueSize`、`extensionListenerMaxBytes`）会被接受，但不改变任何行为。

[差异](../../../divergences.md)中有一行 “Where extension classes come from”。

## 替换扩展

每一类 Java 扩展，以及在本服务器上承担其职责的东西。

### 预置期望

在启动时创建期望的扩展会变成初始化器：一个期望的 JSON 文件（`initializationJsonPath`，它也接受 glob 模式，并且可以监视变化）、一个 OpenAPI 规范（`initializationOpenAPIPath`），或由回调插件导出、在 `initializationClass` 中指明的初始化器类。[初始化期望](initializing-expectations.md)对每一种都有说明。

### 提供你自己的控制面路由

`/mockserver/extensions/` 之下没有你自己的路由。对这类路径的请求就是普通请求，与任何其他请求一样按期望匹配。对于你的测试要调用的操作，比如重新加载测试数据，请在你自己的路径上创建一个以[回调](../../../callback-plugins.md)作答的期望，或者把数据放在有自己 REST 端点的 [CRUD 数据存储](crud-data-store.md)中。

### 监听服务器的行为

要跟踪服务器所回答的请求，以及它添加和删除的期望：

- 在测试运行时检索已记录的请求、请求与响应对或日志（[验证](verification.md)、[API 参考](api.md)）；
- 把指标导出到 Prometheus，把追踪导出到 OpenTelemetry 收集器（[可观测性](observability.md)）；
- 在期望作答之后，由期望自身发送一个 webhook（[前置与后置动作](before-and-after-actions.md)）；
- 查看[仪表板](dashboard.md)。

### 模板辅助函数

响应模板和转发模板没有 `ext.<name>` 辅助函数。请使用模板引擎内置的辅助函数（[响应模板](response-templates.md)），对于它们无法表达的逻辑，则用[回调插件](../../../callback-plugins.md)中的回调类来取代模板。

### 过滤每个请求并转换每个响应

没有每个请求或响应都会经过的钩子。对于常见的此类需求：

| 需求 | 在本服务器上 |
| --- | --- |
| 在每个被模拟的端点上拒绝没有凭据的请求 | `dataPlaneAuthenticationRequired`（[配置](configuration.md)） |
| 给每个响应添加一个标头 | `defaultResponseHeaders`（[配置](configuration.md)） |
| 用代码决定期望回答哪些请求 | 期望匹配器中的 [WASM 规则](wasm-rules.md) |
| 修改响应 | [WASM 规则](wasm-rules.md)中的 `shape_response`、[响应模板](response-templates.md)，或针对被转发响应的转发回调 |
