# 控制面认证

<!-- languages:begin -->
[English](../../../guide/control-plane-auth.md) · [Русский](../../ru/guide/control-plane-auth.md) · **中文** · [Español](../../es/guide/control-plane-auth.md)
<!-- languages:end -->
<!-- translation of docs/guide/control-plane-auth.md: d7c5ced285c9 -->

<!-- example-env: MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read -->

默认情况下，任何能访问服务器端口的人都可以创建期望（expectation）、读取每个已记录的请求并重置服务器。对于在你笔记本上、只存活一轮测试的服务器，这没有问题。
由团队共享的服务器，或其他机器可以访问的服务器，应当询问谁在调用它自己的 API（**控制面**，即 `/mockserver/` 下的所有路径），以及每个调用方可以做什么。
本页先完成这项设置，然后列出为共享服务器的其余部分加固的设置。

示例以某个团队共享的测试服务器为背景：CI 流水线（用户 `ci`）加载期望并重置服务器；开发人员（用户 `viewer`）只能查看它记录了什么。

```mermaid
flowchart TD
    accTitle: 控制面请求要通过的检查
    accDescr: /mockserver/ 下的请求在服务器处理之前，先检查浏览器来源，再检查凭据，最后检查调用方的角色。
    R["PUT /mockserver/expectation"] --> O{"来自服务器不信任的浏览器页面？"}
    O -->|是| F1["403 Forbidden"]
    O -->|否| A{"有有效的证书、令牌或密码？"}
    A -->|否| U["401 Unauthorized"]
    A -->|是| Z{"调用方的角色是否允许此操作？"}
    Z -->|否| F2["403 Forbidden"]
    Z -->|是| H["服务器处理它"]
```

第一项检查针对浏览器的 `Origin`，始终开启，见 [CORS](cors.md)。另外两项在你按下文开启之前是关闭的。你的代码发往被模拟路径的请求（**数据面**）不会经过其中任何一项。

## 要求 API 使用密码

HTTP Basic 认证设置起来最快：一个用户名和一个密码，所有 HTTP 客户端和浏览器都能发送。服务器从不保存密码本身，只保存它的哈希。用 `htpasswd` 为每个用户生成一个：

```sh nocheck
htpasswd -nbB -C 12 ci 'tea-for-two'
```

```text
ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi
```

启动服务器时给出用户，用 `;` 分隔。每个用户的第三个字段（在哈希之后）是可选的：它给出该用户所属的组，供[为每个调用方分配角色](#为每个调用方分配角色)使用。

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
  -e 'MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers' \
  -e MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true \
  -e MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read \
  quay.io/oxidestack/mock-server:9.4.1
```

服务器只通过 HTTPS 接受 Basic 凭据，HTTPS 与 HTTP 在同一个端口上提供。以 `ci` 的身份创建一个期望；`-k` 表示接受服务器自己的证书（如何改为信任它，见 [HTTPS 和 TLS](tls.md)）：

```bash status=201
curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

没有凭据时，请求会被以 `401` 和一个质询拒绝，所以通过 HTTPS 打开仪表盘的浏览器会询问用户名和密码：

```bash status=401
curl -ski -X PUT https://localhost:1080/mockserver/reset
```

```text
HTTP/2 401
www-authenticate: Basic realm="MockServer control plane", charset="UTF-8"
content-type: text/plain; charset=utf-8

Unauthorized for control plane - no basic authorization header found
```

相同的凭据通过明文 HTTP 发送同样会被拒绝，并且不带质询，因此浏览器永远不会被要求以未加密的方式发送密码：

```bash status=401
curl -s -u 'ci:tea-for-two' -X PUT http://localhost:1080/mockserver/reset
```

```text
Unauthorized for control plane - basic authentication requires TLS
```

被模拟的路径保持开放；被测代码不需要凭据：

```bash
curl -s http://localhost:1080/inventory/42
```

### 在测试代码中

每个客户端在每个控制面请求上，以及为回调和断点打开的 WebSocket 上，都会发送凭据。请按服务器的要求通过 TLS 连接：

<!-- tabs -->

**Java**

```java
MockServerClient mockServer = new MockServerClient("mocks.example.com", 1080)
    .withSecure(true)
    .withControlPlaneBasicAuthentication("ci", System.getenv("MOCKS_PASSWORD"));
```

**JavaScript**

```javascript
const mockServer = mockServerClient('mocks.example.com', 1080, '', true, undefined, {
  basicAuthUsername: 'ci',
  basicAuthPassword: process.env.MOCKS_PASSWORD,
});
```

**Python**

```python
import os

mock_server = MockServerClient(
    "mocks.example.com",
    1080,
    secure=True,
    control_plane_basic_auth=("ci", os.environ["MOCKS_PASSWORD"]),
)
```

**REST API**

```bash
curl -sk -u 'ci:tea-for-two' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

<!-- /tabs -->

### 服务器如何处理密码

- **只接受哈希。** 明文密码会被拒绝，未知的哈希格式也一样：bcrypt（`$2y$`、`$2b$`、`$2a$`，来自 `htpasswd -B`）、argon2（`$argon2id$`、`$argon2i$`、`$argon2d$`，来自 `argon2` 工具）或 PBKDF2（`$pbkdf2-sha256$`、`$pbkdf2-sha512$`，来自 Python 的 passlib）。
- **合理的工作因子。** 每次校验都在请求等待期间进行，所以服务器接受 bcrypt 的 cost 为 4 到 16、PBKDF2 的迭代次数为 10,000 到 10,000,000，以及 argon2 最多 256 MiB、16 趟和 16 条通道。
  对于弱于 bcrypt cost 10、PBKDF2-SHA256 600,000 次迭代或 argon2id 19 MiB 加 2 趟的哈希，服务器在启动时会发出警告；单独的 `htpasswd -B` 使用 cost 5，因此要加 `-C 12`。
- **拒绝启动。** 开启 Basic 认证后，如果没有配置任何用户，或者某个条目格式有误或工作因子超出范围，服务器就不会启动。
- **减缓猜测。** 同一地址输入 5 次错误密码后，该地址在下一次尝试前要等待：1 秒，逐次翻倍，最多 60 秒。已经登录的用户不受影响，但位于同一个共享地址之后的客户端（NAT 网关、负载均衡器）会共同承担新登录的等待。
- **日志中没有这些信息。** 配置端点从不返回用户，控制面请求会被记录（在 `retrieve`、仪表盘和日志中），其凭据已被遮蔽。在 `TRACE` 级别，服务器还会把原始网络流量（包括请求头）打印到控制台：不要在这些输出会被共享的地方运行 `TRACE`。

用户不止几个时，把它们放在一个文件中，格式为 `htpasswd -B` 写出的格式，每行一个 `name:hash[:groups]`，用 `#` 写注释，并让 `controlPlaneBasicAuthenticationUsersFile` 指向它。
文件中的用户与 `controlPlaneBasicAuthenticationCredentials` 中的用户合并使用。请让该文件只能被运行服务器的用户读取。

## 为每个调用方分配角色

启用 `controlPlaneAuthorizationEnabled` 后，每个控制面操作都需要一个**角色**，而 `controlPlaneScopeMapping` 把角色授予 Basic 用户的组，或者
[OIDC](#接受来自身份提供方的令牌) 令牌所携带的作用域（scope）和组。本页的服务器映射了 `qa-team=mutate` 和 `viewers=read`。`viewer` 可以列出期望：

```bash
curl -sk -u 'viewer:look-only' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

但不能删除它们：

```bash status=403
curl -sk -u 'viewer:look-only' -X PUT https://localhost:1080/mockserver/clear -d '{ "path": "/inventory/42" }'
```

```text
Forbidden for control plane
```

角色是逐级包含的：每个角色都允许前一个角色允许的一切。

| 角色 | 允许 |
| --- | --- |
| `read` | 所有 `GET`，以及只读的 `PUT`：`retrieve`（带 `extractBodiesLargerThan` 或 `forwardUnmatchedTo` 的除外，它们会改变状态）、`verify`、`verifySequence`、`verifySLO`、`diff`、`explain`、`explainUnmatched`、`debugMismatch`、`lint`、`files/retrieve`、`files/list`、仪表盘。 |
| `mutate` | 其余所有操作：`expectation`、`clear`、`reset`、`configuration`、`chaosExperiment`、`template/test`、LLM 端点。 |
| `admin` | 目前与 `mutate` 相同；为将来的管理操作保留。 |

- **默认关闭。** 所属组没有映射到任何角色的调用方什么都不能做；空的或未知的角色不授予任何权限。
- **多个组：** 取其中最高的角色。同时属于 `viewers` 和 `qa-team` 的用户得到 `mutate`。
- **原因留在服务器上。** 被拒绝的调用方得到 `403` 和 `Forbidden for control plane`；日志会说明它拥有哪个角色、需要哪个角色。开启审计日志后，拒绝记为 `outcome=FORBIDDEN`，其余记为 `outcome=AUTHORIZED`。
- **需要已知的调用方。** 角色来自 Basic 用户和 OIDC 令牌；两者都没有配置时，就没有可授权的对象。

## 接受来自身份提供方的令牌

如果你的组织已经签发 OpenID Connect 访问令牌，服务器可以接受它们来代替密码。指定签发方（issuer），以及发给本服务器的令牌所带的受众（audience）；服务器通过提供方的发现文档
`{issuer}/.well-known/openid-configuration` 找到其签名密钥，除非你在 `controlPlaneOidcJwksUri`（一个 URL 或文件）中给出其地址：

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER=https://login.example.com \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE=mock-server \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES=mocks \
  quay.io/oxidestack/mock-server:9.4.1
```

之后调用方发送 `Authorization: Bearer <token>`。服务器检查令牌的签名、签发方、受众、过期时间和作用域，并在审计日志中把它的主体（`sub`）记为调用方。服务器对这一设置要求满足以下规则，只要有一条被破坏，它就对每个控制面请求返回 `401`：

- 至少设置了签发方或受众之一；否则，只要是由这些密钥签名的令牌，无论是发给谁的，都会被接受。
- 签发方和密钥地址使用 `https://`；明文 `http://` 仅对 `localhost` 和回环地址接受。
- 令牌带有过期时间（`exp`），并使用非对称算法签名（RS\*、PS\*、ES\*、EdDSA）；HMAC 和无签名的令牌会被拒绝。

被拒绝的调用方只得到 `Unauthorized for control plane`；期望的签发方、受众或作用域写入服务器日志，而不是返回给调用方。作用域从 `scope` 声明中读取，格式为以空格分隔的字符串；
设置 `controlPlaneOidcScopeClaim` 可读取另一个声明，例如 `scp`、`roles` 或 `groups` 中的数组。`controlPlaneScopeMapping` 把这些值映射为角色。

客户端发送令牌的方式：Java 中用 `withControlPlaneJWT(token)`（或每次请求都会再次获取的 `Supplier<String>`，这样令牌可以刷新），Node 客户端的选项中用 `bearerToken` 或 `bearerTokenSupplier`，
Python 中用 `control_plane_bearer_token` 或 `control_plane_bearer_token_supplier`。

## 接受由你自己的密钥签名的 JWT

没有身份提供方时，自己签发令牌，并把公钥以 JSON Web Key Set 的形式（文件或 URL）交给服务器：

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneJWTAuthenticationRequired=true \
  -Dmockserver.controlPlaneJWTAuthenticationJWKSource=/etc/mock-server/jwks.json \
  -Dmockserver.controlPlaneJWTAuthenticationExpectedAudience=mock-server \
  -Dmockserver.controlPlaneJWTAuthenticationRequiredClaims=scope \
  -Dmockserver.controlPlaneJWTAuthenticationMatchingClaims=sub=ci
```

请求需要带有 `Authorization: Bearer <token>`，令牌由其中一个密钥签名。按上面的设置，令牌还必须是发给 `mock-server` 的，带有 `scope` 声明，并且 `sub` 等于 `ci`。被拒绝的请求会得到 `401` 和原因：

```text
Unauthorized for control plane - JWT audience rejected: [billing]
Unauthorized for control plane - Expired JWT
Unauthorized for control plane - JWT missing required claims: [scope]
Unauthorized for control plane - JWT sub claim has value bob, must be ci
```

只有设置了 `controlPlaneJWTAuthenticationExpectedAudience` 时才检查受众。客户端发送令牌的方式与上文的 OIDC 相同。若要用被模拟的身份提供方签发测试令牌，请见 [OAuth2](oauth2.md)。

## 要求客户端证书

在控制面启用双向 TLS 后，调用方用由你选择的 CA 签发的客户端证书来证明身份。把该 CA 的证书，或一条证书链，以 PEM 文件的形式交给服务器：

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneTLSMutualAuthenticationRequired=true \
  -Dmockserver.controlPlaneTLSMutualAuthenticationCAChain=/etc/mock-server/team-ca.pem
```

```sh nocheck
curl -sk --cert ci-runner.pem --key ci-runner.key -X PUT https://localhost:1080/mockserver/reset
```

没有证书或通过明文 HTTP 发来的请求会得到 `401` 和 `no client certificates found`；带有该 CA 未签发的证书的请求会得到
`no client certificates can be validated by control plane CA`。如何创建 CA 和客户端证书，见 [HTTPS 和 TLS](tls.md)。服务器只检查客户端用其密钥的那张证书：

- 它由链中的某个 CA 签发，可以是直接签发，也可以通过客户端在它之后发送的中间 CA 证书；客户端发送的其他证书只用于帮助找到这条路径，自身从不被信任；
- 它和每张中间证书都在有效期内；
- 它不是 CA 证书，不是自签名的（即使你把它放进了链中），也不是链中的证书之一；
- 如果它列出了密钥用途，则包含数字签名；如果它列出了扩展密钥用途，则包含客户端认证。

没有证书链时，服务器信任由它自己的 CA 签发的客户端证书（`certificateAuthorityCertificate`，或由 `dynamicallyCreateCertificateAuthorityCertificate` 创建的那个）。
对此它从不信任随它附带的 CA，因为该 CA 的私钥是公开的，任何人都可以用它签名：当控制面 mTLS 开启、没有证书链、而把附带的 CA 用作自己的 CA 时，服务器不会启动；
附带的 CA 出现在证书链中时同样不会启动。两种情况下它都会打印用法并退出。会通过更改服务器的 CA 而导致这种情况的 `PUT /mockserver/configuration`，会得到 `400`，并说明应改为设置什么。

Java 客户端通过它的 `ClientConfiguration` 出示证书：设置 `controlPlaneTLSMutualAuthenticationRequired`、`controlPlanePrivateKeyPath`、`controlPlaneX509CertificatePath`
（客户端证书，其后是任何中间证书）以及 `controlPlaneTLSMutualAuthenticationCAChain`（它为验证服务器自己的证书而信任的 CA），并把它传给 `new MockServerClient(configuration, host, port)`。
Node 客户端在选项中接受 `clientCertPemFilePath` 和 `clientKeyPemFilePath`；Python 客户端接受 `client_cert_path` 和 `client_key_path`。

## 控制面认证

上述方法如何组合，以及它们覆盖什么：

- **mTLS、JWT 和 OIDC 叠加。** 开启的每一种都必须通过；mTLS 最先检查。
- **Basic 是替代方式。** 当 Basic 与其中任何一种同时开启时，请求只要带有有效的 Basic 凭据，或者通过了其他所有开启的方法，就能通过。脚本可以使用密码，而服务继续使用它们的令牌。
- **启动时固定。** 本页中决定谁可以调用或可以做什么的每个设置（mTLS、JWT、OIDC 和 Basic 的设置，`controlPlaneAuthorizationEnabled`、`controlPlaneScopeMapping`）都在服务器启动时读取。
  更改其中之一的 `PUT /mockserver/configuration` 会得到应答，但值被忽略，日志会这样说明，所以能访问配置端点的人无法关闭认证或给自己分配角色：

  ```bash
  curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/configuration -d '{
    "controlPlaneBasicAuthenticationRequired": false
  }'
  ```

  ```bash status=401
  curl -sk -X PUT https://localhost:1080/mockserver/reset
  ```

- **覆盖什么。** `/mockserver/` 下的每个路径：期望、clear、reset、verify、retrieve、`bind`、`stop`、仪表盘及其实时 WebSocket、指标端点，以及 MCP 端点（`/mockserver/mcp`）。
- **不覆盖什么。** `/mockserver/status` 和 `/mockserver/ready` 无需凭据即可应答，所以健康检查不需要凭据：

  ```bash
  curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status
  ```

- **MCP 会话**经过认证，但不按工具检查角色：请把任何已认证的 MCP 调用方都视为能够修改服务器。
- **浏览器中的仪表盘**无法给它的 WebSocket 附带 bearer 令牌：在 JWT 或 OIDC 之后，请通过带认证的反向代理提供它，或使用 Basic 或双向 TLS。

## 保护被模拟的路径和代理

上面的检查保护控制面。另有两个独立的设置保护其余部分：

- **被模拟的路径。** `dataPlaneAuthenticationRequired` 和 `dataPlane*` 属性使每个数据面请求都必须带有 HTTP Basic 凭据、bearer 令牌或 API 密钥，无论服务器如何启动。DNS 模拟不在其覆盖范围内。
  属性见[配置](configuration.md)。
- **代理。** 设置了 `proxyAuthenticationUsername`、`proxyAuthenticationPassword` 以及可选的 `proxyAuthenticationRealm` 后，对于缺少有效 `Proxy-Authorization` 凭据的 `CONNECT` 或被代理的请求，
  服务器会返回 `407 Proxy Authentication Required` 和 `Proxy-Authenticate: Basic realm="…"`。方案名 `Basic` 可以是任意 ASCII 大小写，令牌前可有一个或多个空格；令牌本身按原样精确比较。
  对其他主机的绝对形式请求（`GET http://other/…`）会在匹配任何期望之前被拒绝。`Proxy-Authorization` 头在检查后即被移除，因此不会出现在日志、`retrieve`、录制或被代理的 WebSocket 握手中。

Java 客户端的 `withProxyConfiguration()` 是另一回事：它设置客户端如何通过你网络中的代理访问服务器，并不给服务器增加认证（[客户端](clients.md)）。

## 加固共享服务器

认证只是其中一层。对于其他人能访问的服务器：

- 不要把端口暴露给不需要它的网络，或绑定到回环地址；
- 在测试开始前才启动服务器，测试后就停止；
- 把浏览器对控制面的访问限制在需要它的来源（[CORS](cors.md)）；
- 对每个连接都要求客户端证书，包括数据面（[HTTPS 和 TLS](tls.md)）；
- 设置下面的值。

启动时，服务器会对 `localBoundIP`、`attemptToProxyIfNoMatchingExpectation`、`forwardProxyBlockPrivateNetworks` 以及请求解析限制中每个未设置的项发出警告，并指出未来的主版本将默认采用的值。
每一项都可以通过环境变量、`-Dmockserver.<name>=` 选项或属性文件中的一行来设置（[配置](configuration.md)）。

| 设置 | 值 | 效果 |
| --- | --- | --- |
| `localBoundIP` | `127.0.0.1` | 只监听回环地址。在容器中请保留 `0.0.0.0`，并在容器、网络或编排器层面限制访问。 |
| `attemptToProxyIfNoMatchingExpectation` | `false` | 没有期望匹配的请求会得到 `404`，而不是被转发到它所指向的主机。 |
| `forwardProxyBlockPrivateNetworks` | `true` | 转发和代理会拒绝解析到回环、链路本地、私有（RFC 1918）、运营商级 NAT（`100.64.0.0/10`）或云元数据地址（如 `169.254.169.254`）的目标。启动时固定。 |
| `forwardProxyAllowedHosts`、`forwardProxyDeniedHosts` | `api.example.com,*.partner.example`；`10.0.0.0/8` | 转发、被代理和被重放的请求、webhook 以及按 URL 获取 OpenAPI，只发往列出的主机，或从不发往被拒绝的主机、域名和 CIDR 块；拒绝列表优先。服务器直接连接时，CIDR 块还会与名称解析出的地址匹配。启动时固定。 |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `JVM`，或 `CUSTOM` 并配合 `forwardProxyTLSCustomTrustX509Certificates` | 依据一组标准的受信任根，或你的 CA 包，检查上游 HTTPS 证书。默认值 `ANY` 信任所有证书。 |
| `tlsAllowInsecureProtocols` | `false`（默认值） | 只协商 TLS 1.2 和 1.3。`tlsProtocols=TLSv1.3` 则要求 1.3。 |
| `maxInitialLineLength` | `8192` | 限制请求行。默认值为 64 KiB。 |
| `maxHeaderSize` | `16384` | 限制 HTTP/1.1、HTTP/2 和 HTTP/3（其中 URL 算作请求头）上的请求头，以及从上游读取的响应头。默认值为 256 KiB。 |
| `maxChunkSize` | `16384` | 限制分块正文的单个块。 |
| `maxRequestBodySize`、`maxResponseBodySize` | 你最大的负载 | 限制正文大小。 |
| `metricsEnabled` | `false`（默认值） | 完全没有指标端点。 |
| `velocityDisallowClassLoading` | `true`（默认值） | Velocity 模板不能加载类。 |

`JVM` 信任标准 Java 信任库的根，由本服务器自己的 TLS 库检查（[差异](../../../divergences.md)）。响应模板用 Velocity 或 Mustache 编写；JavaScript 模板不会运行，所以 `javascript*` 设置没有效果（[响应模板](response-templates.md)）。

### 保护指标抓取端点

除非开启 `metricsEnabled`，否则 `/mockserver/metrics` 是关闭的；开启后它属于控制面，一旦开启认证，抓取器就像其他调用方一样需要凭据。认证关闭时，任何能访问该端口的人都能读取其标签：
服务器转发到的主机（`upstream_host`，仅主机，最多 500 个不同的值，其余记为 `_other`），以及在使用 [LLM 响应模拟](llm-response-mocking.md)时，令牌和成本序列的提供方与模型。
要保持关闭，可以不启用它，在网络层面只放行你的抓取器（防火墙规则、Kubernetes `NetworkPolicy`），或者改用 OpenTelemetry（`otelMetricsEnabled`）或 Prometheus 远程写入（`prometheusRemoteWriteEnabled`）主动推送指标，它们不需要端点（[可观测性](observability.md)）。

```bash status=404
curl -sk -o /dev/null -u 'ci:tea-for-two' https://localhost:1080/mockserver/metrics
```

## 参考

每个设置都只在启动时读取。环境变量是属性名的大写形式，单词之间用 `_`，并加前缀 `MOCKSERVER_`，表中另有说明的除外。

| 属性 | 默认值 | 含义 |
| --- | --- | --- |
| `controlPlaneBasicAuthenticationRequired` | `false` | 在控制面接受 Basic 凭据。 |
| `controlPlaneBasicAuthenticationCredentials` | 空 | 用户，`name:hash[:groups]`，以 `;` 或换行分隔。配置端点从不返回它。 |
| `controlPlaneBasicAuthenticationUsersFile` | 空 | 同样格式的用户文件，与上面的合并使用。 |
| `controlPlaneBasicAuthenticationAllowInsecure` | `false` | 通过明文 HTTP 接受 Basic 凭据。仅用于私有网络中的测试；服务器启动时会发出警告。在终止 TLS 的代理之后，应让它改用 HTTPS 连接服务器。 |
| `controlPlaneAuthorizationEnabled` | `false` | 每个控制面操作都需要角色。 |
| `controlPlaneScopeMapping` | 空 | 以逗号分隔的 `group=role` 对：`platform-admins=admin,qa-team=mutate,viewers=read`。 |
| `controlPlaneOidcAuthenticationRequired` | `false` | 要求 OIDC 访问令牌。 |
| `controlPlaneOidcIssuer` | 空 | 必需的 `iss`；也是发现密钥的位置。 |
| `controlPlaneOidcJwksUri` | 空 | 提供方的密钥，URL 或文件；为空时从签发方发现。 |
| `controlPlaneOidcAudience` | 空 | 必需的 `aud`。 |
| `controlPlaneOidcRequiredScopes` | 空 | 令牌必须全部带有的作用域，以逗号分隔。 |
| `controlPlaneOidcScopeClaim` | `scope` | 保存作用域的声明：以空格分隔的字符串，或数组。 |
| `controlPlaneJWTAuthenticationRequired` | `false` | 要求由 JWK 源中的某个密钥签名的 JWT。 |
| `controlPlaneJWTAuthenticationJWKSource` | 空 | JSON Web Key Set，文件或 URL。 |
| `controlPlaneJWTAuthenticationExpectedAudience` | 空 | 必需的 `aud`；为空时不检查。 |
| `controlPlaneJWTAuthenticationRequiredClaims` | 空 | 必须存在的声明，以逗号分隔：`scope,sub`。 |
| `controlPlaneJWTAuthenticationMatchingClaims` | 空 | 必须具有某个值的声明，以逗号分隔的 `name=value`：`sub=ci,scope=internal`。 |
| `controlPlaneTLSMutualAuthenticationRequired` | `false` | 要求控制面请求带有客户端证书。 |
| `controlPlaneTLSMutualAuthenticationCAChain` | 空 | 签发客户端证书的 CA，PEM。环境变量 `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`。 |
| `controlPlanePrivateKeyPath` | 空 | 用于 Java 客户端：它出示的密钥。环境变量 `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`。 |
| `controlPlaneX509CertificatePath` | 空 | 用于 Java 客户端：它出示的证书，其后是中间证书。环境变量 `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`。 |

在运行 Java 客户端的 JVM 中，`controlPlaneTLSMutualAuthenticationCAChain` 也是客户端为验证服务器证书而信任的唯一一组 CA，所以它必须包含签发该证书的 CA。
当客户端和启动服务器的启动器在同一个 JVM 中共用该属性时，请给服务器一个它自己的 CA（`certificateAuthorityCertificate`、`certificateAuthorityPrivateKey`），并把它放进证书链。

## 接下来去哪里

| 目的 | 阅读 |
| --- | --- |
| 创建 CA 和客户端证书，并提供 HTTPS | [HTTPS 和 TLS](tls.md) |
| 选择哪些网页可以调用控制面 | [CORS](cors.md) |
| 模拟签发你的令牌的身份提供方 | [OAuth2](oauth2.md) |
| 用审计日志记录谁调用了控制面 | [配置](configuration.md) |
