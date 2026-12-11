# 模拟 OpenID Connect 提供方

<!-- languages:begin -->
[English](../../../guide/oidc-provider.md) · [Русский](../../ru/guide/oidc-provider.md) · **中文** · [Español](../../es/guide/oidc-provider.md)
<!-- languages:end -->
<!-- translation of docs/guide/oidc-provider.md: df189eb662d2 -->

负责用户登录或校验 bearer 令牌的代码需要一个身份提供方来对接。一个请求 `PUT /mockserver/oidc` 就能把 mock-server 变成这样的提供方：它发布发现文档和签名密钥，并应答授权、令牌、userinfo、内省、撤销、登出和设备端点。它签发的令牌用其发布的密钥签名，因此对照发现文档校验这些令牌的库会像接受真实提供方的令牌一样接受它们。

可以用它来测试使用 OpenID Connect 登录用户的应用、校验访问令牌的 API，或使用设备流程的命令行工具；也可以测试它们如何处理已过期、签发者不对或签名损坏的令牌。如果要自己逐个期望地编写提供方的应答，请参阅 [OAuth2](oauth2.md)。

```mermaid
sequenceDiagram
    accTitle: 应用对模拟提供方完成用户登录
    accDescr: 应用读取发现文档，把浏览器送到 authorize，然后用授权码换取令牌。
    participant B as 浏览器
    participant A as 你的应用
    participant M as mock-server
    A->>M: GET /.well-known/openid-configuration
    M-->>A: 各端点和签发者
    A->>B: 302 到 /authorize
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 到 redirect_uri，带 code 和 state
    B->>A: GET /callback?code=...&state=...
    A->>M: POST /token (code, code_verifier)
    M-->>A: id_token, access_token, refresh_token
    A->>M: GET /.well-known/jwks.json
    M-->>A: 用于校验它们的公钥
```

本页的示例模拟一家网店的提供方：其 Web 应用 `shop-web` 让顾客 Ada 登录，并用她的访问令牌调用网店的订单 API `orders-api`。

## 创建提供方

发送提供方的配置。所有字段都是可选的：空请求体（`{}`）得到的提供方使用[配置](#配置)表中的默认值。下面这个配置给出了客户端、访问令牌所面向的 API、用户，以及她的令牌所携带的声明（claim）：

<!-- tabs -->

**Java**

```java
import java.util.List;
import java.util.Map;

import org.mockserver.client.MockServerClient;
import org.mockserver.oidc.OidcProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.mockOpenIdProvider(
    new OidcProviderConfiguration()
        .setClientId("shop-web")
        .setAudience("orders-api")
        .setSubject("ada")
        .setScopes(List.of("openid", "profile", "email", "orders:read"))
        .setAdditionalClaims(Map.of(
            "name", "Ada Lovelace",
            "email", "ada@example.com",
            "email_verified", true
        ))
);
```

**JavaScript**

```javascript
// mockserver-client 没有针对提供方的调用：通过 HTTP 发送配置
await fetch('http://localhost:1080/mockserver/oidc', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    clientId: 'shop-web',
    audience: 'orders-api',
    subject: 'ada',
    scopes: ['openid', 'profile', 'email', 'orders:read'],
    additionalClaims: { name: 'Ada Lovelace', email: 'ada@example.com', email_verified: true },
  }),
});
```

**Python**

```python
import requests

# Python 客户端没有针对提供方的调用：通过 HTTP 发送配置
requests.put(
    "http://localhost:1080/mockserver/oidc",
    json={
        "clientId": "shop-web",
        "audience": "orders-api",
        "subject": "ada",
        "scopes": ["openid", "profile", "email", "orders:read"],
        "additionalClaims": {"name": "Ada Lovelace", "email": "ada@example.com", "email_verified": True},
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "email_verified": true
  }
}'
```

<!-- /tabs -->

服务器返回 `201 Created`，附带它添加的九个期望；Java 客户端把它们作为 `Expectation[]` 返回。每个期望都有固定的 `id`，你可以据此在[仪表板](dashboard.md)中找到它，或将其清除（[清除与重置](clearing-and-resetting.md)）：

| 期望 `id` | 请求 | 应答内容 |
| --- | --- | --- |
| `oidc.discovery` | `GET /.well-known/openid-configuration` | 发现文档 |
| `oidc.jwks` | `GET /.well-known/jwks.json` | 公开的签名密钥，JWK 集合形式 |
| `oidc.authorize` | `GET /authorize` | 携带授权码的重定向 |
| `oidc.token` | `POST /token` | 令牌，适用于下面的每种授权类型 |
| `oidc.userinfo` | `GET /userinfo` | 有效访问令牌对应的用户声明 |
| `oidc.introspect` | `POST /introspect` | 令牌是否有效及其声明 |
| `oidc.revoke` | `POST /revoke` | `200`，此后该令牌不再有效 |
| `oidc.logout` | `GET /logout` | 会话结束 |
| `oidc.deviceAuthorization` | `POST /device_authorization` | 设备码和用户码 |

除发现和登出之外，其余端点的路径都可以修改（[配置](#配置)）；发现文档总是给出实际使用的路径。

## 让应用指向它

把提供方的**签发者**（issuer）`http://localhost:1080` 交给你的应用。支持发现的库会从发现文档读取其他一切：

```bash
curl -s http://localhost:1080/.well-known/openid-configuration
```

```text
{
  "issuer" : "http://localhost:1080",
  "authorization_endpoint" : "http://localhost:1080/authorize",
  "token_endpoint" : "http://localhost:1080/token",
  "userinfo_endpoint" : "http://localhost:1080/userinfo",
  "jwks_uri" : "http://localhost:1080/.well-known/jwks.json",
  "introspection_endpoint" : "http://localhost:1080/introspect",
  "revocation_endpoint" : "http://localhost:1080/revoke",
  "end_session_endpoint" : "http://localhost:1080/logout",
  "device_authorization_endpoint" : "http://localhost:1080/device_authorization",
  "response_types_supported" : [ "code" ],
  "response_modes_supported" : [ "query" ],
  "grant_types_supported" : [ "authorization_code", "client_credentials", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code" ],
  "code_challenge_methods_supported" : [ "S256", "plain" ],
  "token_endpoint_auth_methods_supported" : [ "client_secret_basic", "client_secret_post", "none" ],
  "id_token_signing_alg_values_supported" : [ "RS256" ],
  "scopes_supported" : [ "openid", "profile", "email", "orders:read" ],
  "subject_types_supported" : [ "public" ],
  "claims_supported" : [ "iss", "sub", "aud", "exp", "iat", "nbf", "nonce", "at_hash", "name", "preferred_username", "email", "email_verified", "scope" ]
}
```

签发者就是请求所到达的地址：运行在 Docker 或 Testcontainers 选定端口上的提供方，公布的就是你的应用所使用的那个端口。Spring Security 等库会拒绝签发者与其获取地址不一致的发现文档，因此除非你的应用期望一个固定的签发者，否则不要设置 `issuer`（[签发者](#签发者)）。

Spring Boot 资源服务器只需要签发者；它从 `jwks_uri` 获取密钥，并用它校验每个访问令牌：

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: http://localhost:1080
          audiences: orders-api
```

## 为服务获取令牌

以自身名义调用订单 API 的服务使用客户端凭据授权。请求一个 scope，访问令牌就会携带它：

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials&scope=orders:read'
```

```text
{
  "access_token" : "eyJraWQiOiI0ZjM1...",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "scope" : "orders:read"
}
```

没有 `id_token`，因为 scope 不包含 `openid`。访问令牌是 JWT；解码其载荷即可看到 API 会检查的声明：

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials&scope=orders:read' \
  | jq -r .access_token \
  | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson'
```

```text
{
  "iss": "http://localhost:1080",
  "sub": "ada",
  "aud": "orders-api",
  "iat": 1796162321,
  "nbf": 1796162321,
  "exp": 1796165921,
  "scope": "orders:read",
  "client_id": "shop-web",
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "email_verified": true
}
```

没有 `scope` 的请求得到提供方的 `scopes`，这里是全部四个。带有任何其他 `grant_type` 或没有 `grant_type` 的请求，应答方式相同：令牌端点只检查授权码和设备码这两种授权。

## 让用户登录

Web 应用通过授权码授权让用户登录，如本页开头的图所示。浏览器访问 `/authorize` 不需要登录页面：服务器立即以重定向应答，指向 `redirect_uri`，并带上新的授权码和收到的 `state`。该授权码就是要在 `/token` 兑换的那个。

下面这段同时扮演浏览器和应用。它使用 `S256` 方法的 PKCE；verifier 及其 challenge 是 RFC 7636 的示例对：

```bash
VERIFIER=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
CHALLENGE=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM

# 浏览器：GET /authorize，并从重定向中读取授权码
LOCATION=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:1080/authorize?response_type=code\
&client_id=shop-web&redirect_uri=http://localhost:3000/callback&scope=openid%20email\
&state=st-81&nonce=nc-27&code_challenge=$CHALLENGE&code_challenge_method=S256")
echo "$LOCATION"
CODE=$(echo "$LOCATION" | sed 's/.*code=\([^&]*\).*/\1/')

# 应用：兑换授权码，并解码 id_token
curl -s -X POST http://localhost:1080/token \
  -d "grant_type=authorization_code&code=$CODE&redirect_uri=http://localhost:3000/callback&code_verifier=$VERIFIER" \
  | jq -r .id_token \
  | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson'
```

```text
http://localhost:3000/callback?code=mock-auth-code-3c11f6d3-cc01-4642-8433-9be548866cfb&state=st-81
{
  "iss": "http://localhost:1080",
  "sub": "ada",
  "aud": "shop-web",
  "iat": 1796162327,
  "nbf": 1796162327,
  "exp": 1796165927,
  "nonce": "nc-27",
  "at_hash": "eS6mSH1CqFK_I0ynvoTwkw",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada Lovelace"
}
```

`id_token` 面向客户端 `shop-web`，并携带授权请求发送的 `nonce`；`at_hash` 把它与一同签发的访问令牌绑定。响应中还有面向 `orders-api` 的 `access_token` 和一个 `refresh_token`。

令牌端点对兑换施加真实提供方所用的规则，所以你的应用流程中的错误在这里同样会失败。下面每一种都以 `400` 和 `invalid_grant` 应答：

- 授权码未知、已兑换过，或已超过 60 秒；
- `redirect_uri` 与授权请求发送的不一致；
- 授权请求发送了 `code_challenge` 而缺少 `code_verifier`，或二者不匹配（`plain` 按原样比较二者；`S256`，即未指定方法时的方法，用 verifier 的 SHA-256 哈希与 challenge 比较）。

`/authorize` 本身在缺少 `redirect_uri` 时以 `400` 应答，在 `response_type` 不是 `code` 时重定向并带上 `error=unsupported_response_type`。

### 刷新令牌

授权码和设备授权会返回 `refresh_token`。用 `refresh_token` 授权可以把它换成新令牌；应答带有新的刷新令牌。服务器不会查找刷新令牌，所以任何值都会被接受：

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=refresh_token&refresh_token=mock-refresh-0d7479be'
```

## 让设备登录

电视或没有浏览器的命令行工具使用设备授权（RFC 8628）。它请求设备码，向用户显示 `user_code` 和 `verification_uri`，并轮询令牌端点，直到用户批准。这里没有批准页面：提供方的 `deviceCodePendingPolls` 指定在设备获批之前有多少次轮询以 `authorization_pending` 应答。创建一个让设备等待两次轮询的提供方：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-tv",
  "subject": "ada",
  "deviceCodePendingPolls": 2
}'
```

然后启动流程并轮询三次：

```bash status=200,400,400,200
DEVICE_CODE=$(curl -s -X POST http://localhost:1080/device_authorization -d 'scope=openid profile' \
  | jq -r .device_code)

for poll in 1 2 3; do
  curl -s -X POST http://localhost:1080/token \
    -d "grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=$DEVICE_CODE" \
    | jq -c '{error, scope}'
done
```

```text
{"error":"authorization_pending","scope":null}
{"error":"authorization_pending","scope":null}
{"error":null,"scope":"openid profile"}
```

设备授权的响应如下；用户码由不含元音的字母表中的八个字母组成，分为两组，每组四个：

```text
{
  "device_code" : "mock-device-code-02a71247-a7cd-44fb-9917-a4589b49f701",
  "user_code" : "NMVS-HZNX",
  "verification_uri" : "http://localhost:1080/device",
  "verification_uri_complete" : "http://localhost:1080/device?user_code=NMVS-HZNX",
  "expires_in" : 300,
  "interval" : 5
}
```

服务器在 `/device` 不提供任何内容：该 URI 是供你的工具显示的。在默认的 `deviceCodePendingPolls` 为 `0` 时，第一次轮询就拿到令牌。一个设备码只发放一次令牌；此后，以及签发 300 秒之后，令牌端点以 `400` 和 `expired_token` 应答。服务器不会强制设备遵守 `interval`：每次轮询都立即应答。

## 检查、撤销和登出

提供方也应答资源服务器或应用就其持有的令牌所发起的调用。重新创建网店的提供方，这会替换设备示例中的提供方：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": { "name": "Ada Lovelace", "email": "ada@example.com", "email_verified": true }
}'
```

然后让一个令牌依次经过 userinfo、内省和撤销：

```bash status=200,200,200,200,200,401
TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)

# userinfo：有效 bearer 令牌对应的用户声明
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"

# 内省（RFC 7662）：有效，并带有令牌的声明
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, aud}'

# 撤销（RFC 7009），然后再各调用一次
curl -s -X POST http://localhost:1080/revoke -d "token=$TOKEN"
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"
```

```text
{
  "sub" : "ada",
  "name" : "Ada Lovelace",
  "email" : "ada@example.com",
  "email_verified" : true
}
{"active":true,"sub":"ada","aud":"orders-api"}
{"active":false}
{"error":"invalid_token"}
```

- **`/userinfo`** 应答令牌的 `sub` 和所有附加声明。没有 `Authorization: Bearer` 头时以 `401` 和 `WWW-Authenticate: Bearer` 应答；令牌无效时以 `401`、`WWW-Authenticate: Bearer error="invalid_token", ...` 和 `{"error":"invalid_token"}` 应答。
- **`/introspect`** 检查收到的令牌：不透明令牌会被查找，JWT 则对照提供方的密钥及其 `exp`、`nbf` 和 `iat` 校验（允许 60 秒的误差）。有效的令牌应答 `active: true` 及其声明；其他任何令牌（未知、已过期、已撤销、被篡改、由其他密钥签名）只应答 `{"active": false}`。没有 `token` 的请求以 `400` 和 `invalid_request` 应答。
- **`/revoke`** 无论令牌是什么都以 `200` 和空响应体应答，此后该令牌不再有效。

`/logout` 结束一个会话。带有 `post_logout_redirect_uri` 时重定向到那里，并附上收到的 `state`；没有时以 `200` 和一个简短的 HTML 页面应答：

```bash
curl -s -i 'http://localhost:1080/logout?post_logout_redirect_uri=http://localhost:3000/&state=st-90' | head -2
```

```text
HTTP/1.1 302 Found
location: http://localhost:3000/?state=st-90
```

## 要求客户端认证

默认情况下，令牌端点对任何人都应答。设置 `enforceClientAuthentication` 可让它检查客户端的凭据 `clientId` 和 `clientSecret`，二者可按 OAuth 2.0 允许的两种方式之一发送：`Authorization: Basic` 头（`client_secret_basic`），或表单参数 `client_id` 和 `client_secret`（`client_secret_post`）：

<!-- tabs -->

**Java**

```java
mockServer.mockOpenIdProvider(
    new OidcProviderConfiguration()
        .setClientId("shop-web")
        .setClientSecret("shop-web-secret")
        .setEnforceClientAuthentication(true)
);
```

**JavaScript**

```javascript
await fetch('http://localhost:1080/mockserver/oidc', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    clientId: 'shop-web',
    clientSecret: 'shop-web-secret',
    enforceClientAuthentication: true,
  }),
});
```

**Python**

```python
requests.put(
    "http://localhost:1080/mockserver/oidc",
    json={"clientId": "shop-web", "clientSecret": "shop-web-secret", "enforceClientAuthentication": True},
).raise_for_status()
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "clientSecret": "shop-web-secret",
  "enforceClientAuthentication": true
}'
```

<!-- /tabs -->

下面第一个请求用 Basic 头认证，第二个用表单参数；第三个不发送凭据：

```bash status=200,200,401
curl -s -o /dev/null -u shop-web:shop-web-secret -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
curl -s -o /dev/null -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=shop-web&client_secret=shop-web-secret'
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
```

```text
{"error":"invalid_client","error_description":"client authentication failed"}
```

缺少或错误的凭据会得到带有该响应体和 `WWW-Authenticate: Basic` 头的 `401`。配置中没有 `clientSecret` 时，密钥为 `mock-client-secret`。

## 签发不透明访问令牌

有些提供方签发的访问令牌是引用而不是 JWT，API 只能通过内省了解它们。设置 `opaqueAccessToken` 即可签发这样的令牌；`id_token` 仍是已签名的 JWT：

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"opaqueAccessToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
echo "$TOKEN"
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, scope}'
```

```text
mock-opaque-b747d550-4026-4a80-a2bb-7e6d83032bcf
{"active":true,"sub":"mock-user","scope":"openid profile email"}
```

不透明令牌在过期、被撤销或服务器被重置之前一直有效。这样的提供方只对自己的不透明令牌做内省：JWT 在那里不是有效的。

## 测试失败路径

三个设置会让提供方签发你的代码必须拒绝的令牌，这样你就能测试它确实会拒绝。每个设置都适用于提供方签发的所有令牌：

| 设置 | 令牌哪里有问题 |
| --- | --- |
| `issueExpiredToken` | `exp` 在一小时之前 |
| `wrongIssuer` | `iss` 是在签发者后面追加 `/wrong`，因此与发现文档不匹配 |
| `tamperedSignature` | 签名的第一个字符被改动，因此无法通过 JWKS 校验（不透明访问令牌保持原样） |

被测 API 对这些令牌都应应答 `401`。提供方自己不接受过期令牌：

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"issueExpiredToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
```

```text
{"active":false}
```

要让一个测试的令牌失败而下一个测试的令牌通过，请在修改设置后重新创建提供方；下一节说明这会替换什么。

## 提供方如何工作

### 一次只有一个提供方

每个 `PUT /mockserver/oidc` 都以同样的固定 id 添加它的九个期望，所以第二次调用会替换第一个提供方的期望，发现文档描述的是最新的提供方。授权码、设备码、不透明令牌和撤销记录会保留在服务器中，直到[重置](clearing-and-resetting.md)；重置也会移除提供方及其期望，此后 `/.well-known/openid-configuration` 应答 `404`。服务器对授权码、设备码、不透明令牌和撤销记录每种最多保留 10,000 个，先丢弃最旧的。

### 签名密钥

没有密钥材料时，服务器在每次调用中为 `signingAlgorithm` 生成一对密钥，密钥 id（`kid`）随机。缓存了先前提供方 JWKS 的客户端于是会遇到不认识的密钥。若要在多次调用和服务器重启之间保持同一密钥，请提供它，并指定固定的 `keyId`：

- `jwkJson`：作为 JSON 字符串的私有 JWK，RSA 或 EC。未设置 `keyId` 时使用其 `kid`。
- `privateKeyPem`：PEM 私钥；与 `certificatePem` 一起提供时，公布的密钥取自证书。EC 密钥，或缺少 CRT 参数的 RSA 密钥，需要证书。

密钥必须适合算法：`RS256`、`RS384` 和 `RS512` 用 RSA 密钥，`ES256`（P-256）、`ES384`（P-384）和 `ES512`（P-521）用对应曲线的 EC 密钥。其他类型的密钥、仅含公钥的 JWK 或其他算法（`HS256`）会被以 `400` 拒绝，并附带说明原因的消息。

### 签发者

未设置 `issuer` 时，每个用到它的端点（发现文档、每个令牌的 `iss`、设备码的验证 URI）都根据请求来构造它：在发送 `X-Forwarded-Proto: https` 的代理之后，或请求通过 TLS 到达时用 `https`，否则用 `http`；然后是请求的 `Host` 头。没有 `Host` 头时为 `http://localhost:1080`。设置了的 `issuer` 原样使用，不带末尾的 `/`。

### 令牌携带什么

| 声明 | 访问令牌 | ID 令牌 |
| --- | --- | --- |
| `iss` | 签发者 | 签发者 |
| `sub` | `subject` | `subject` |
| `aud` | `audience` | `clientId` |
| `iat`, `nbf` | 签发时间 | 签发时间 |
| `exp` | `iat` 加 `tokenExpirySeconds` | 相同 |
| `scope` | 授予的 scope | — |
| `client_id` | `clientId` | — |
| `nonce` | — | 授权请求的 `nonce`（如果它发送了的话） |
| `at_hash` | — | 访问令牌哈希的左半部分（SHA-256、-384 或 -512，随算法而定） |
| 每个 `additionalClaims` 条目 | 是 | 是 |

只有授予的 scope 包含 `openid` 时才会签发 ID 令牌。授予的 scope 是请求所要求的那个（`scope` 表单参数，或授权请求或设备请求中的 scope），否则是提供方的 `scopes`。令牌响应带有 `token_type` `Bearer`、`expires_in`、`scope`，对于授权码、设备码和刷新令牌授权还带有 `refresh_token`。令牌响应带有 `cache-control: no-store`。

## 配置

`PUT /mockserver/oidc` 的请求体；每个字段都是可选的。模式见 [API 参考](api.md)。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `issuer` | 取自请求 | 签发者 URL（[签发者](#签发者)） |
| `subject` | `mock-user` | 用户：令牌和 userinfo 中的 `sub` |
| `clientId` | `mock-client` | 客户端：ID 令牌的 `aud`，访问令牌的 `client_id` |
| `clientSecret` | `mock-client-secret` | `enforceClientAuthentication` 检查的密钥 |
| `audience` | `mock-audience` | 访问令牌的 `aud` |
| `scopes` | `["openid", "profile", "email"]` | 请求未指定时授予的 scope；同时也是 `scopes_supported` |
| `tokenExpirySeconds` | `3600` | 令牌的有效期：`expires_in`，以及 `iat` 之后的 `exp` |
| `additionalClaims` | 无 | 添加到两种令牌和 userinfo 的声明 |
| `signingAlgorithm` | `RS256` | `RS256`、`RS384`、`RS512`、`ES256`、`ES384` 或 `ES512` |
| `jwkJson` | 自动生成 | 作为私有 JWK 的签名密钥（[签名密钥](#签名密钥)） |
| `privateKeyPem`, `certificatePem` | 自动生成 | PEM 形式的签名密钥及其证书 |
| `keyId` | JWK 的 `kid`，否则随机 | 密钥及每个令牌的 `kid` |
| `jwksPath` | `/.well-known/jwks.json` | JWKS 端点的路径 |
| `authorizePath` | `/authorize` | 授权端点的路径 |
| `tokenPath` | `/token` | 令牌端点的路径 |
| `userinfoPath` | `/userinfo` | userinfo 端点的路径 |
| `introspectPath` | `/introspect` | 内省端点的路径 |
| `revokePath` | `/revoke` | 撤销端点的路径 |
| `deviceAuthorizationPath` | `/device_authorization` | 设备授权端点的路径 |
| `deviceCodePendingPolls` | `0` | 设备获批之前以 `authorization_pending` 应答的轮询次数 |
| `enforceClientAuthentication` | `false` | 在令牌端点检查客户端凭据 |
| `opaqueAccessToken` | `false` | 签发作为引用的访问令牌，通过内省检查 |
| `issueExpiredToken` | `false` | 签发 `exp` 已过的令牌 |
| `wrongIssuer` | `false` | 签发 `iss` 与发现文档不匹配的令牌 |
| `tamperedSignature` | `false` | 签发签名无法通过校验的令牌 |

## 各端点应答的错误

| 端点 | 条件 | 状态 | 响应体或头 |
| --- | --- | --- | --- |
| `PUT /mockserver/oidc` | 未知的 `signingAlgorithm`，或无法读取或不适合它的密钥 | `400` | 以文本给出的原因 |
| `/authorize` | 没有 `redirect_uri` | `400` | `invalid_request` |
| `/authorize` | `response_type` 不是 `code` | `302` | 重定向上带 `error=unsupported_response_type` |
| `/token` | 强制客户端认证且失败 | `401` | `invalid_client`，`WWW-Authenticate: Basic` |
| `/token` | 授权码、`redirect_uri` 或 PKCE verifier 错误 | `400` | `invalid_grant` |
| `/token` | 设备尚未获批 | `400` | `authorization_pending` |
| `/token` | 设备码未知、已使用或已过期 | `400` | `expired_token` |
| `/userinfo` | 没有 bearer 令牌 | `401` | `WWW-Authenticate: Bearer` |
| `/userinfo` | 令牌无效 | `401` | `invalid_token` |
| `/introspect` | 没有 `token` 参数 | `400` | `invalid_request` |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 自己编写提供方的应答，或模拟提供方的单个端点 | [OAuth2](oauth2.md) |
| 改为模拟 SAML 身份提供方 | [SAML](../../../guide/saml.md) |
| 为每次测试运行在 Docker 选定的端口上启动服务器 | [Testcontainers](../../../guide/testcontainers.md) |
| 从仪表板创建提供方 | [仪表板](dashboard.md) |
