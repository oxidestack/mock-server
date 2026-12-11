# CORS

<!-- languages:begin -->
[English](../../../guide/cors.md) · [Русский](../../ru/guide/cors.md) · **中文** · [Español](../../es/guide/cors.md)
<!-- languages:end -->
<!-- translation of docs/guide/cors.md: 0fbe394704be -->

在浏览器中运行的 Web 应用，只有在服务器的响应带有该浏览器所期望的 CORS 头时，才能调用 mock-server。本页说明如何为你模拟的响应开启这些头、
如何把它们收窄到某一个源，以及哪些网页可以使用服务器自己的 API（它受另外的保护）。

示例以一家商店的单页应用为背景，它部署在 `https://shop.example.com`，代码通过 `GET /cart` 读取购物车，并且在发送带自定义头的
`POST /checkout` 之前，浏览器会先请求许可：

```mermaid
sequenceDiagram
    accTitle: 浏览器在跨源请求之前先请求许可
    accDescr: shop.example.com 上的页面向 mock-server 发送预检 OPTIONS，得到允许的方法和头，然后发送真正的 POST。
    participant B as 浏览器，位于 https://shop.example.com 的页面
    participant M as mock-server
    B->>M: OPTIONS /checkout, Origin 和 Access-Control-Request-Method: POST
    M-->>B: 200, Access-Control-Allow-Origin 和 Allow-Methods
    B->>M: POST /checkout, Origin: https://shop.example.com
    M-->>B: 201, Access-Control-Allow-Origin: https://shop.example.com
```

服务器把两套策略分开：

| 请求的对象 | 是否带 CORS 头 | 由什么设置 |
| --- | --- | --- |
| 模拟和代理的响应（数据面） | 仅在你开启时 | `enableCORSForAllResponses` 和 `cors*` 属性 |
| 服务器自己的 API（`/mockserver/` 之下）及其 WebSocket（控制面） | 始终带，但只针对它信任的网页 | `controlPlaneCorsAllowOrigin`、`controlPlaneTrustedHostSuffixes` |

## 让 Web 应用读取模拟的响应

模拟购物车：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/cart" },
  "httpResponse": { "body": "{\"items\": 2}" }
}'
```

响应目前不带 CORS 头，所以浏览器会给页面返回一个错误，而不是购物车：

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 12

{"items": 2}
```

为每个模拟和代理的响应开启 CORS。对运行中的服务器，把设置发送到配置端点；它对此后写出的每个响应生效：

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "enableCORSForAllResponses": true
}'
```

若想从一开始就生效，在服务器启动时设置它，可以用镜像的环境变量，也可以用二进制文件的 `-D` 选项：

```sh nocheck
docker run --rm -p 1080:1080 -e MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true quay.io/oxidestack/mock-server:9.2.1
```

```sh nocheck
mock-server run -p 1080 -Dmockserver.enableCORSForAllResponses=true
```

这两条命令会启动一个服务器，所以示例检查不会运行它们。现在同一个请求会得到页面的源，以及浏览器可以使用的方法和头：

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-expose-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-max-age: 0
connection: keep-alive
content-length: 12

{"items": 2}
```

如此处所示，`cors*` 属性留空时，服务器会原样返回请求携带的 `Origin`，没有时返回 `*`。这样，浏览器访问的任何网站都能读取模拟的响应；
测试环境通常正需要这样，而[只允许一个源](#只允许一个源)可以收窄范围。

## 响应浏览器的预检

对于不是普通 `GET` 或表单提交的请求，例如带 JSON 正文或自定义头的 `POST`，浏览器会先发送**预检**（preflight）：一个带有 `Origin` 和
`Access-Control-Request-Method` 头的 `OPTIONS` 请求。当没有期望匹配预检时，服务器自己用 `200` 和 CORS 头响应它，对任何路径都如此：

```bash
curl -i -X OPTIONS http://localhost:1080/checkout \
  -H "Origin: https://shop.example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: X-Basket-Id"
```

```text
HTTP/1.1 200 OK
version: 9.2.0
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: X-Basket-Id
access-control-expose-headers: X-Basket-Id
access-control-max-age: 0
connection: keep-alive
content-length: 0
```

浏览器声明要发送的头（`Access-Control-Request-Headers`）会被允许并暴露。匹配器中没有 `method` 或方法为 `OPTIONS` 的期望也会匹配预检，
这时由它的动作来响应：当浏览器调用你的期望时，请给期望指定方法。

## 只允许一个源

把 `corsAllowOrigin` 设为你的应用所在的那一个源，并把方法和头收窄到它实际使用的那些。这样每个响应都写明这个源，无论请求的
`Origin` 是什么，所以浏览器不会让其他任何网站读取它：

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowOrigin": "https://shop.example.com",
  "corsAllowMethods": "GET, POST",
  "corsAllowHeaders": "Content-Type",
  "corsMaxAgeInSeconds": 600
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: GET, POST
access-control-allow-headers: Content-Type
access-control-expose-headers: Content-Type
access-control-max-age: 600
```

请求更多头的预检仍会得到它们，它们会被追加到 `corsAllowHeaders` 之后：请求 `X-Basket-Id` 的预检会得到
`access-control-allow-headers: Content-Type, X-Basket-Id`。`corsMaxAgeInSeconds` 让浏览器在这么多秒内复用预检的答复，
而不是在每个请求之前都再问一次。

## 随跨源请求发送 Cookie

使用 `credentials: 'include'`（Cookie 或 HTTP 认证）发起调用的页面需要 `access-control-allow-credentials: true`，而此时浏览器会拒绝 `*` 源。
设置 `corsAllowCredentials` 后，服务器会用请求自己的 `Origin` 来代替 `corsAllowOrigin` 作答：

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowCredentials": true
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://other.example.com
access-control-allow-credentials: true
access-control-allow-methods: GET, POST
```

> [!WARNING]
> 开启 credentials 后，每个源的请求都会得到该源本身作为答复，因此浏览器访问的任何网站都能带着该浏览器的 Cookie 读取模拟的响应。
> 请只在模拟数据不敏感的环境中使用。

## 哪些网页可以使用服务器自己的 API

服务器自己的 API（`/mockserver/` 之下的所有路径，包括 MCP 和指标）、仪表盘的实时日志以及回调 WebSocket，只有在发送请求的页面是服务器信任的页面时才会响应浏览器。
当 `controlPlaneCorsAllowOrigin` 为空（默认）时，满足以下条件的页面被视为可信：

- 位于 `localhost`、`127.0.0.1` 或 `[::1]`，任意端口，http 或 https：前端开发服务器 `http://localhost:5173`、浏览器测试；
- 由服务器自己提供，使用请求所访问的主机和端口，例如仪表盘，当该主机是 `localhost`、IP 地址、单段名称（Docker、Compose 或 Kubernetes 的服务短名，
  如 `http://mockserver:1080`），或以 `.svc`、`.svc.cluster.local` 或 `.internal` 结尾的名称（`host.docker.internal`、
  云服务商的私有 DNS 名称）时。

不是浏览器的工具（curl、客户端库、你的测试所用的 HTTP 客户端）不发送 `Origin`，不受影响。上面各节中的设置对这里没有任何影响。

`localhost` 上的页面会得到它自己的源：

```bash
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: http://localhost:5173"
```

任何其他页面都会被 `403` 拒绝，发生在服务器处理请求之前，也在任何期望能够响应它之前，无论其方法是什么。它的预检得到的答复不带
`Access-Control-Allow-*` 头，所以浏览器根本不会发送该请求。沙盒框架和从文件打开的页面所发送的 `Origin: null` 同样被拒绝。

```bash status=403
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 403 Forbidden
content-type: text/plain; charset=utf-8
version: 9.2.0
connection: keep-alive
content-length: 98

Forbidden for control plane - this browser origin is not allowed (see controlPlaneCorsAllowOrigin)
```

来自这类页面的 WebSocket 连接以同样的方式被拒绝。

### 让另一个页面使用 API

当另一台主机上的页面必须操控服务器时，例如 `https://admin.example.com` 上的管理工具，在服务器启动时把它的源列入
`controlPlaneCorsAllowOrigin`。该列表会取代 `localhost` 默认值：请列出你需要的每个源，用逗号分隔。

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN="https://admin.example.com, http://localhost:5173" \
  quay.io/oxidestack/mock-server:9.2.1
```

它只能在启动时设置：`PUT /mockserver/configuration` 会忽略它并记录一条警告，因此发给服务器的请求无法放宽谁可以向它发送请求。`*` 会让每个网站通过其访客的浏览器读取并更改服务器；
只在服务器能触及的一切都无关紧要的环境中使用它。

### 用另一个名称打开仪表盘

仪表盘是服务器自己提供的页面，所以在上面列出的名称下它是可信的。通过任何其他名称访问它，例如 ingress 后面的 `https://mocks.example.com`，
它会像外来页面一样被拒绝，即使 `controlPlaneCorsAllowOrigin` 列出了其他源。要么把该地址列入 `controlPlaneCorsAllowOrigin`，要么，
对于你的网络能解析的私有域（`cluster.local` 以外的 Kubernetes 集群域、企业内部区域），把它的结尾加入 `controlPlaneTrustedHostSuffixes`：

```sh nocheck
mock-server run -p 1080 -Dmockserver.controlPlaneTrustedHostSuffixes=corp.example
```

这样，`https://mocks.corp.example` 上的仪表盘就是可信的。后缀涵盖其下的名称，而不包括后缀本身；`corp.example`、`.corp.example` 和
`*.corp.example` 含义相同。公共后缀，即任何人都可以在其下注册名称的后缀（`com`、`co.uk`、`github.io`），不会信任任何东西：服务器在启动时为它记录一条错误，
对任何其他无法使用的条目记录一条警告。与源列表一样，它在启动时就固定了。

### 这项检查防范什么

信任规则阻止其他网站通过访客的浏览器使用服务器的 API 和 WebSocket，也包括通过 **DNS 重绑定**：恶意网站把它自己的名称指向服务器的地址，
使它的页面看起来像是服务器提供的页面。这正是为什么以任意名称提供的页面不被信任。该规则不能阻止：

- 控制你的机器如何解析名称的人（恶意 Wi-Fi 网络、你本地网络中的欺骗主机、对你集群 DNS 的写权限），他可以重绑定除 IP 地址和 `localhost` 之外的任何可信名称；
- 针对你选择信任的公共名称的重绑定攻击；
- 在把服务器用作代理的浏览器中访问的网站，因为那时该页面与服务器同源。

在可能发生其中任何一种情况的地方，例如在公共 Wi-Fi 下的笔记本电脑上，或在能访问服务器的浏览器里运行着不可信页面的环境，还应要求
[控制面认证](../../../guide/control-plane-auth.md)。

对服务器 API 所处理路径的预检（`/mockserver/` 之下的任何路径，以及像 `/reset` 这样的旧的无前缀路径，且方法是 API 在那里处理的方法）按此规则回答，绝不由期望回答。
对这类路径上另一种方法的预检，例如对模拟的 GraphQL API 的 `POST /graphql`，若没有期望匹配，就只允许那一种方法作答。

## 参考

每个属性都可以设为环境变量、`-Dmockserver.<name>=` 选项，或属性文件中的一行（[配置](configuration.md)）。数据面属性也可以在运行中的服务器上通过
`PUT /mockserver/configuration` 更改；两个控制面属性则不能。

| 属性 | 环境变量 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | `false` | 给每个模拟和代理的响应加上下面的 CORS 头。 |
| `enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | `false` | 对没有期望匹配的预检，在任何路径上都用下面的 CORS 头作答。服务器会在遇到第一个这样的预检时自己把它打开，所以实际上始终开启。 |
| `corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | 空 | `access-control-allow-origin`。留空时返回请求的 `Origin`，没有则返回 `*`。`corsAllowCredentials` 开启时被忽略。 |
| `corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | 空 | `access-control-allow-methods`。留空时发送 `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`。 |
| `corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | 空 | `access-control-allow-headers` 和 `access-control-expose-headers`，外加预检所请求的头。留空且没有请求任何头时，发送 `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`。 |
| `corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | `false` | `access-control-allow-credentials`。为 `true` 时，允许的源就是请求的 `Origin`。 |
| `corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | `0` | `access-control-max-age`：浏览器可以缓存预检答复多久。`0` 表示请它不要缓存。 |
| `controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | 空 | 可以使用服务器自己的 API 和 WebSocket 的源，用逗号分隔。留空则允许 `localhost`、`127.0.0.1` 和 `[::1]` 上的页面。仅在启动时设置。 |
| `controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | 空 | 名称结尾，用逗号分隔，在这些名称下由服务器自己提供的页面是可信的。公共后缀会被拒绝。仅在启动时设置。 |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 为服务器自己的 API 要求令牌、客户端证书或密码 | [控制面认证](../../../guide/control-plane-auth.md) |
| 用 HTTPS 提供模拟，大多数 Web 应用都期望如此 | [HTTPS 和 TLS](../../../guide/tls.md) |
| 模拟浏览器应用的登录流程 | [OAuth2](../../../guide/oauth2.md) |
| 设置任何属性，并了解它的值是如何读取的 | [配置](configuration.md) |
