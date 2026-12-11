# 仪表盘隐私

<!-- languages:begin -->
[English](../../../guide/dashboard-privacy.md) · [Русский](../../ru/guide/dashboard-privacy.md) · **中文** · [Español](../../es/guide/dashboard-privacy.md)
<!-- languages:end -->
<!-- translation of docs/guide/dashboard-privacy.md: 0681a6507852 -->

位于 `/mockserver/dashboard` 的仪表盘带有一个分析模块，可以向兼容 PostHog 的采集端点发送匿名使用事件。按发布时的状态，它不会发送任何内容：
二进制文件、镜像和 Helm chart 都没有设置分析端点和密钥，项目本身也没有分析账号。本页说明：如果你为它配置了自己的端点和密钥，它会发送什么、
何时发送，以及让它保持关闭的所有方式。

## 何时会发送

```mermaid
flowchart TD
    accTitle: 仪表盘在发送任何使用事件之前所做的检查
    A["仪表盘页面加载"] --> B{"dashboardAnalyticsEnabled 为 true？"}
    B -- 否 --> X["不发送，也不提示"]
    B -- 是 --> C{"端点和密钥都已设置？"}
    C -- 否 --> X
    C -- 是 --> D{"Do Not Track、Global Privacy Control，或已在此浏览器中选择退出？"}
    D -- 是 --> X
    D -- 否 --> E{"离线，或是自动化浏览器？"}
    E -- 是 --> X
    E -- 否 --> S["提示显示一次；事件发送"]
```

只有同时满足以下所有条件，才会发送事件：

- [`dashboardAnalyticsEnabled`](configuration.md) 为 `true`（默认值）；
- [`dashboardAnalyticsEndpoint`](configuration.md) 和
  [`dashboardAnalyticsKey`](configuration.md) 都已设置，而发布的任何产物都没有设置；
- 浏览器既没有发送 Do Not Track，也没有发送 Global Privacy Control，且用户没有选择退出；
- 浏览器在线，并且不受自动化程序驱动（`navigator.webdriver`）。

否则，仪表盘既不发送也不显示任何内容。真正发送时，它只统计你的浏览器打开了仪表盘的哪些视图，绝不涉及服务器模拟或代理的流量；
它第一次处于活动状态时，会显示一条带有 **Opt out** 和 **Got it** 按钮的提示。

## 会发送什么

只有一种事件，`view`：页面加载时发送一次，之后每次打开另一个视图时再发送一次。它只携带一个值，即视图名称，例如 `traffic`、`composer` 或 `chaos`，
外加一个只在本次页面加载期间有效的随机标识符，别无其他。

## 绝不发送的内容

事件只携带来自固定列表的视图名称，从不包含自由文本，因此以下内容都不可能到达分析后端：

- 请求的 URL、路径、查询字符串或主机名；
- 请求或响应的头，其中包括 `Authorization` 和 `Cookie` 这类凭据；
- 请求或响应的正文；
- 期望、模拟配置或场景状态；
- 端口、IP 地址或文件路径；
- 错误消息或堆栈跟踪；
- 经过服务器的任何流量内容。

## 没有 Cookie，没有标识符

模块使用浏览器的 `fetch`，不带凭据，把每个事件发送到端点的采集路径：

- 它不设置 Cookie；
- 它不会向 `localStorage` 或 `sessionStorage` 写入任何跟踪标识符：随机标识符只存在于页面内存中，每次页面加载都是独立的，没有任何东西能把多次访问关联起来；
- 它不记录点击、输入的文字，也不记录会话。

## 如何关闭

按发布时的默认值，没有什么需要关闭。如果你设置了端点和密钥，可以用三个开关停止发送，每个开关都各自有效。

### 对所有人，在服务器上

把 [`dashboardAnalyticsEnabled`](configuration.md) 设为 `false`：无论其他设置如何，都不会发送任何内容，提示也不会显示。

```bash nocheck
MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED=false mock-server run -p 1080
```

端点或密钥留空，效果相同。端点只能在服务器启动之前设置：`PUT /mockserver/configuration` 无法更改它，因此控制面的调用方
不能让所有查看者的浏览器把事件发到别处。

### 仅对自己，通过提示

仪表盘提示上的 **Opt out** 会把你的选择以 `mockserver.analytics.optOut` 为键保存在浏览器的 `localStorage` 中，立即停止一切发送，
并让该模块在此浏览器之后的每次页面加载中保持关闭。

### 仅对自己，在浏览器中

开启 **Do Not Track**（`navigator.doNotTrack === '1'`）或 **Global Privacy Control**
（`navigator.globalPrivacyControl === true`）后，模块在该次页面加载中什么都不做：没有事件，也没有提示。
