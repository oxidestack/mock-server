# 模拟 OAuth2 流程

<!-- languages:begin -->
[English](../../../guide/oauth2.md) · [Русский](../../ru/guide/oauth2.md) · **中文** · [Español](../../es/guide/oauth2.md)
<!-- languages:end -->
<!-- translation of docs/guide/oauth2.md: e1bb3f115744 -->

调用受 OAuth2 保护的 API 的代码，会先向授权服务器申请访问令牌，然后在每次调用中带上该令牌。本页用普通的期望模拟两端，
让你的测试决定签发哪个令牌、它能开启哪些调用，以及它何时过期或被拒绝。

期望让你手工给出每个令牌、每个声明和每种错误，这正是测试异常路径所需要的。当被测代码要获取 discovery 文档，
并用密钥集校验令牌签名时，[内置的 OpenID Connect 提供方](../../../guide/oidc-provider.md) 是更省事的办法：一次调用就搭起整个提供方，
令牌由它所发布的密钥签名。

```mermaid
sequenceDiagram
    accTitle: 服务先获取令牌，再带着它调用 API
    accDescr: 授权服务器和库存 API 都是同一个 mock-server 上的期望。
    participant C as 被测代码
    participant M as mock-server
    C->>M: POST /oauth/token (client credentials)
    M-->>C: 200, access_token wh-token-1
    C->>M: GET /inventory/42, Authorization: Bearer wh-token-1
    M-->>C: 200, 库存水平
```

示例围绕一个仓库展开。后台服务 `warehouse-sync` 用它为自己获取的令牌，从库存 API（`GET /inventory/42`）读取库存水平。
Web 应用 `warehouse-web` 让员工登录，并代表他们行事。授权服务器和 API 都位于 [快速开始](../../../guide/getting-started.md) 中的服务器上，
地址是 `localhost:1080`；请把代码的令牌 URL 和 API 基础 URL 指向那里。

## 为服务获取令牌

背后没有用户的服务使用 **client credentials**（客户端凭据）授权：它把自己的 `client_id` 和 `client_secret` 以表单形式 post 给令牌端点，
并得到一个访问令牌。用 `PARAMETERS` 正文匹配器匹配该表单，并用令牌应答：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import static org.mockserver.model.Parameter.param;
import static org.mockserver.model.ParameterBody.params;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/oauth/token")
            .withBody(params(
                param("grant_type", "client_credentials"),
                param("client_id", "warehouse-sync"),
                param("client_secret", "s3cret")
            ))
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "no-store")
            .withBody(json("{\"access_token\": \"wh-token-1\", \"token_type\": \"Bearer\", "
                + "\"expires_in\": 3600, \"scope\": \"inventory:read inventory:write\"}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/oauth/token',
    body: {
      type: 'PARAMETERS',
      parameters: {
        grant_type: ['client_credentials'],
        client_id: ['warehouse-sync'],
        client_secret: ['s3cret'],
      },
    },
  },
  httpResponse: {
    statusCode: 200,
    headers: { 'Cache-Control': ['no-store'] },
    body: {
      access_token: 'wh-token-1',
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'inventory:read inventory:write',
    },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="POST",
        path="/oauth/token",
        body={
            "type": "PARAMETERS",
            "parameters": {
                "grant_type": ["client_credentials"],
                "client_id": ["warehouse-sync"],
                "client_secret": ["s3cret"],
            },
        },
    )
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["no-store"]},
        body={
            "access_token": "wh-token-1",
            "token_type": "Bearer",
            "expires_in": 3600,
            "scope": "inventory:read inventory:write",
        },
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["client_credentials"],
        "client_id": ["warehouse-sync"],
        "client_secret": ["s3cret"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["no-store"] },
    "body": {
      "access_token": "wh-token-1",
      "token_type": "Bearer",
      "expires_in": 3600,
      "scope": "inventory:read inventory:write"
    }
  }
}'
```

<!-- /tabs -->

服务发出的令牌请求现在会得到令牌：

```bash
curl -i -X POST http://localhost:1080/oauth/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret'
```

```text
HTTP/1.1 200 OK
Cache-Control: no-store
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 131

{
  "access_token" : "wh-token-1",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "scope" : "inventory:read inventory:write"
}
```

以 JSON 对象给出的响应正文会作为 JSON 发送，并自动加上 `Content-Type: application/json; charset=utf-8`。
表单匹配器把正文当作 URL 编码的表单字段来读取并解码，要求所列的每个字段都存在且值匹配；字段的顺序、其他字段以及请求的 `Content-Type` 都不影响匹配。
没有 `client_secret`，或密钥不同的请求不匹配，服务器会以 `404` 应答。

### 当客户端在请求头中发送凭据时

许多 OAuth2 库把客户端的凭据作为 HTTP Basic 认证发送，即 `Authorization: Basic` 后跟 Base64 编码的 `client_id:client_secret`，
并且只 post 授权类型。请改为匹配该请求头，而不是表单字段：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] },
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["client_credentials"] }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "access_token": "wh-token-1", "token_type": "Bearer", "expires_in": 3600 }
  }
}'
```

`d2FyZWhvdXNlLXN5bmM6czNjcmV0` 是 `warehouse-sync:s3cret` 的 Base64（`printf 'warehouse-sync:s3cret' | base64`），
所以 `curl -u` 发送的正是这个请求头：

```bash
curl -i -u warehouse-sync:s3cret -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

### 应对范围更窄的请求

只想要部分权限的客户端会发送 `scope` 字段。它的请求同样匹配第一个期望，因为该期望的匹配器没有提到 `scope`，
所以请给范围更窄的应答更高的 `priority`：服务器会选取优先级最高的匹配期望。

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["client_credentials"],
        "scope": ["inventory:read"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "access_token": "wh-read-token",
      "token_type": "Bearer",
      "expires_in": 3600,
      "scope": "inventory:read"
    }
  },
  "priority": 10
}'
```

```bash
curl -s -X POST http://localhost:1080/oauth/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory%3Aread'
```

应答是 `wh-read-token`。包含多个值的 scope 是一个字段，各值以空格分隔（`"scope": ["inventory:read inventory:write"]`）；
表单把空格发送为 `+` 或 `%20`，两者都能匹配。

## 用令牌保护 API

API 的期望决定哪些令牌能开启它。三个期望就涵盖了大多数测试所需：正确的令牌得到库存水平，没有 `Authorization` 头的请求得到 `401`，
带任何其他凭据的请求得到带 `error="invalid_token"` 的 `401`。

```mermaid
flowchart TD
    accTitle: 库存 API 的期望如何应答 GET
    R[GET /inventory/42] --> H{有 Authorization 头吗？}
    H -->|没有| U[401，没有令牌]
    H -->|Bearer wh-token-1| OK[200，库存水平]
    H -->|其他任何值| I[401，invalid_token]
```

```bash status=201,201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wh-token-1"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "sku": "42", "inStock": 3 }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory/.*",
    "headers": { "!Authorization": [".*"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Bearer realm=\"inventory\""] }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/.*",
    "headers": { "Authorization": ["!Bearer wh-token-1"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Bearer realm=\"inventory\", error=\"invalid_token\""] }
  }
}'
```

带令牌、不带请求头、以及带另一个令牌：

```bash status=200,401,401
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wh-token-1'
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer stolen-token'
```

`!` 表示对其后内容取反。用在请求头名称上，`"!Authorization": [".*"]` 匹配没有 `Authorization` 头的请求。
用在值上，`["!Bearer wh-token-1"]` 匹配 `Authorization` 头里是其他任何内容的请求。若要让 API 对任何 bearer 令牌而不是某一个令牌开放，
请用正则表达式匹配该值，`["Bearer .+"]`。

> [!WARNING]
> `"!Authorization": ["Bearer .+"]` 并不表示“没有 bearer 令牌”。它只对名称取反，所以它匹配的是带有某个*其他*请求头、
> 且其值匹配 `Bearer .+` 的请求；没有 `Authorization` 头的请求，或带 `Basic` 凭据的请求，都不匹配它。请使用上面的两种写法。

### 按令牌允许的内容应答

JWT 形式的令牌把它的 scope 和主体作为声明携带。`jwt` 匹配器从 `Authorization` 头中读取令牌（在 `Bearer ` 前缀之后），
并匹配其声明，每个声明可以是确切的值或正则表达式。这里，`scope` 声明包含 `inventory:write` 的令牌可以更新商品 42，
任何其他 bearer 令牌则得到带 `error="insufficient_scope"` 的 `403`：

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.Jwt.jwt;

mockServer
    .when(
        request()
            .withMethod("PUT")
            .withPath("/inventory/42")
            .withJwt(jwt().withClaim("scope", ".*inventory:write.*"))
    )
    .withPriority(10)
    .respond(response().withStatusCode(204));

mockServer
    .when(
        request()
            .withMethod("PUT")
            .withPath("/inventory/42")
            .withHeader("Authorization", "Bearer .+")
    )
    .respond(
        response()
            .withStatusCode(403)
            .withHeader("WWW-Authenticate",
                "Bearer error=\"insufficient_scope\", scope=\"inventory:write\"")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: {
      method: 'PUT',
      path: '/inventory/42',
      jwt: { claims: { scope: '.*inventory:write.*' } },
    },
    httpResponse: { statusCode: 204 },
    priority: 10,
  },
  {
    httpRequest: {
      method: 'PUT',
      path: '/inventory/42',
      headers: { Authorization: ['Bearer .+'] },
    },
    httpResponse: {
      statusCode: 403,
      headers: {
        'WWW-Authenticate': ['Bearer error="insufficient_scope", scope="inventory:write"'],
      },
    },
  },
]);
```

**Python**

```python
from mockserver import Jwt

mock_server.when(
    HttpRequest(
        method="PUT",
        path="/inventory/42",
        jwt=Jwt(claims={"scope": ".*inventory:write.*"}),
    ),
    priority=10,
).respond(HttpResponse(status_code=204))

mock_server.when(
    HttpRequest(
        method="PUT",
        path="/inventory/42",
        headers={"Authorization": ["Bearer .+"]},
    )
).respond(
    HttpResponse(
        status_code=403,
        headers={
            "WWW-Authenticate": ['Bearer error="insufficient_scope", scope="inventory:write"']
        },
    )
)
```

**REST API**

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "PUT",
    "path": "/inventory/42",
    "jwt": { "claims": { "scope": ".*inventory:write.*" } }
  },
  "httpResponse": { "statusCode": 204 },
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "PUT",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer .+"] }
  },
  "httpResponse": {
    "statusCode": 403,
    "headers": {
      "WWW-Authenticate": ["Bearer error=\"insufficient_scope\", scope=\"inventory:write\""]
    }
  }
}'
```

<!-- /tabs -->

两个未签名的测试令牌可以演示这一点：第一个带 `"scope": "inventory:read inventory:write"`，第二个带 `"scope": "inventory:read"`。

```bash status=204,403
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtYW5hZ2VyLTIiLCJzY29wZSI6ImludmVudG9yeTpyZWFkIGludmVudG9yeTp3cml0ZSJ9.c2ln'
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwaWNrZXItNyIsInNjb3BlIjoiaW52ZW50b3J5OnJlYWQifQ.c2ln'
```

该匹配器不校验令牌的签名：它在测试中为请求分流，而不是对请求做认证。没有令牌，或令牌不是 JWT 的请求，不匹配它。
除了 `claims`，它还匹配 `issuer`（即 `iss` 声明）、`audience`（`aud`）和 `algorithm`（请求头中的 `alg`），
并可用 `header` 和 `scheme` 读取另一个请求头或方案；完整的匹配器见 [创建期望](creating-expectations.md)。

## 用授权码流程让用户登录

Web 应用用 **authorization code**（授权码）授权让用户登录。浏览器前往授权服务器的 `/authorize` 端点，
该端点带着一次性的 `code` 把浏览器送回应用的 `redirect_uri`；随后应用在令牌端点用该 code 换取令牌。
无法保管密钥的公开客户端，例如 `warehouse-web`，会加上 **PKCE**：在第一步中把随机 `code_verifier` 的哈希作为 `code_challenge` 发送，
在第二步中发送 verifier 本身。

```mermaid
sequenceDiagram
    accTitle: 针对 mock-server 的带 PKCE 授权码流程
    participant B as 浏览器
    participant A as warehouse-web
    participant M as mock-server
    A->>B: 重定向到 /authorize，带 code_challenge 和 state
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 到 /callback?code=wc-code-1&state=...
    B->>A: GET /callback?code=wc-code-1&state=...
    A->>M: POST /oauth/token，带 code 和 code_verifier
    M-->>A: 200，访问令牌、刷新令牌和 ID 令牌
```

本节和下一节的示例都从一个空的服务器开始：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

授权端点用重定向应答，重定向带有应用发来的 `state`，以便应用接受它。Velocity 响应模板把 `state` 从请求复制到 `Location` 头；
请求没有 `state` 时，`$!` 什么也不写：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/authorize",
    "queryStringParameters": {
      "response_type": ["code"],
      "client_id": ["warehouse-web"],
      "redirect_uri": ["https://warehouse.example.com/callback"],
      "code_challenge_method": ["S256"],
      "code_challenge": ["[A-Za-z0-9_-]{43}"]
    }
  },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 302, \"headers\": {\"Location\": [\"https://warehouse.example.com/callback?code=wc-code-1&state=$!request.queryStringParameters.state[0]\"]}}"
  }
}'
```

challenge 每次运行都不同，所以匹配器接受任何 43 个字符的 Base64url 值，这正是 S256 challenge 的长度。浏览器的请求被重定向，带上 code 和它自己的 `state`：

```bash
curl -i 'http://localhost:1080/authorize?response_type=code&client_id=warehouse-web&redirect_uri=https%3A%2F%2Fwarehouse.example.com%2Fcallback&code_challenge_method=S256&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=af0ifjsldkj'
```

```text
HTTP/1.1 302 Found
Location: https://warehouse.example.com/callback?code=wc-code-1&state=af0ifjsldkj
connection: keep-alive
content-length: 0
```

令牌端点用这个 code 换取令牌。verifier 同样每次运行都不同，所以按其允许的字符和长度（43 到 128）来匹配：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["authorization_code"],
        "code": ["wc-code-1"],
        "redirect_uri": ["https://warehouse.example.com/callback"],
        "client_id": ["warehouse-web"],
        "code_verifier": ["[A-Za-z0-9._~-]{43,128}"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["no-store"] },
    "body": {
      "access_token": "wc-access-1",
      "token_type": "Bearer",
      "expires_in": 300,
      "refresh_token": "wc-refresh-1",
      "id_token": "wc-id-token-1",
      "scope": "openid profile inventory:read"
    }
  }
}'
```

```bash
curl -i -X POST http://localhost:1080/oauth/token \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode 'code=wc-code-1' \
  --data-urlencode 'redirect_uri=https://warehouse.example.com/callback' \
  --data-urlencode 'client_id=warehouse-web' \
  --data-urlencode 'code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
```

机密客户端，即持有密钥的服务端应用，把 `client_secret` 作为又一个表单字段，或作为 Basic 凭据发送，如 [为服务获取令牌](#为服务获取令牌) 中所示；请把它加入匹配器。

这些期望不检查 verifier 的哈希是否与 challenge 一致，而且 `wc-id-token-1` 只是占位符，不是 JWT。
当应用要校验其中任何一项时，请使用 [内置的 OpenID Connect 提供方](../../../guide/oidc-provider.md)：它会检查 PKCE 这一对值，并签发真正的 ID 令牌。

## 刷新过期的令牌

访问令牌会过期，应用用它的**刷新令牌**换取新令牌。要测试这条路径，请让 API 先拒绝一次第一个令牌，应答刷新请求，然后接受新令牌。
许多服务器还会**轮换**刷新令牌：应答携带新的刷新令牌，旧的随即失效。`times` 可以模拟这一点：刷新成功一次，
其后的期望对 `wc-refresh-1` 的每次后续使用都以 `invalid_grant` 应答。

```bash status=201,201,201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wc-access-1"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": {
      "WWW-Authenticate": ["Bearer error=\"invalid_token\", error_description=\"The access token expired\""]
    }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["refresh_token"],
        "refresh_token": ["wc-refresh-1"],
        "client_id": ["warehouse-web"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "access_token": "wc-access-2",
      "token_type": "Bearer",
      "expires_in": 300,
      "refresh_token": "wc-refresh-2"
    }
  },
  "times": { "remainingTimes": 1 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["refresh_token"],
        "refresh_token": ["wc-refresh-1"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "invalid_grant", "error_description": "The refresh token is no longer valid" }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wc-access-2"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "sku": "42", "inStock": 3 }
  }
}'
```

应用的调用依次是：过期的令牌被拒绝，刷新成功，新令牌读到库存水平，用旧刷新令牌的第二次刷新失败：

```bash status=401,200,200,400
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-1'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-2'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
```

最后一个应答，就是用户的会话彻底结束时应用所看到的；通常的反应是让用户重新登录。

## 检查代码发送了什么

服务器会记录每个请求，所以测试既可以检查应用发给授权服务器的内容，也可以检查发给 API 的内容。下面的验证检查应用恰好用 code 换了一次令牌，并随之发送了 PKCE verifier：

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/oauth/token")
        .withBody(params(
            param("grant_type", "authorization_code"),
            param("code_verifier", "[A-Za-z0-9._~-]{43,128}")
        )),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// 至少一次，至多一次
await mockServer.verify(
  {
    method: 'POST',
    path: '/oauth/token',
    body: {
      type: 'PARAMETERS',
      parameters: {
        grant_type: ['authorization_code'],
        code_verifier: ['[A-Za-z0-9._~-]{43,128}'],
      },
    },
  },
  1,
  1,
);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(
        method="POST",
        path="/oauth/token",
        body={
            "type": "PARAMETERS",
            "parameters": {
                "grant_type": ["authorization_code"],
                "code_verifier": ["[A-Za-z0-9._~-]{43,128}"],
            },
        },
    ),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["authorization_code"],
        "code_verifier": ["[A-Za-z0-9._~-]{43,128}"]
      }
    }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

同样的验证，换成 `"grant_type": ["refresh_token"]` 和 `"atMost": 1`，可以抓住刷新次数超出应有次数的应用；
在这里它会以 `406` 失败，因为上面的应用刷新了两次。[验证](../../../guide/verification.md) 讲解了计数、顺序，以及等待稍后才到达的请求。

## 为每个请求签发独立的令牌

固定的令牌最容易断言。当并行运行的测试不能共用同一个令牌，或者代码要检查令牌的签发时间时，可以用响应模板按请求生成令牌。
`$uuid` 在每个请求上都是新的随机 UUID，`$now_epoch` 是自 1970 年起的当前秒数。替换固定的 client credentials 应答：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["client_credentials"] }
    }
  },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"access_token\": \"$uuid\", \"token_type\": \"Bearer\", \"expires_in\": 3600, \"issued_at\": $now_epoch}}"
  }
}'
```

```bash
curl -s -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

```text
{
  "access_token" : "f4fc2e8f-2a8e-4490-87e2-24c52e2c4200",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "issued_at" : 1796162310
}
```

Mustache 模板有相同的值，写作 `{{uuid}}` 和 `{{now_epoch}}`。创建期望时会接受 `JAVASCRIPT` 模板，但本服务器没有 JavaScript 引擎：
匹配到它的请求会得到 `500`，带头 `x-mockserver-template-error: true`。请使用 Velocity 或 Mustache。
[响应模板](../../../guide/response-templates.md) 列出了每个变量，以及模板可以从请求中读取什么。

## 模拟授权服务器的错误

令牌端点用一个状态码和一个 JSON 正文来拒绝请求，正文的 `error` 字段给出原因。下面是应用最需要处理的几种：

| `error` | 状态码 | 真实服务器何时发送它 |
| --- | --- | --- |
| `invalid_client` | `401` | 客户端的 id 或密钥有误 |
| `invalid_grant` | `400` | code 或刷新令牌已过期、已被使用或未知 |
| `unsupported_grant_type` | `400` | 服务器不提供该授权 |
| `invalid_scope` | `400` | 客户端请求了它无权拥有的 scope |
| `invalid_request` | `400` | 缺少必需的字段 |

每一种都是一个期望。先从空的服务器开始，再添加三个：

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "client_id": ["warehouse-sync"], "client_secret": ["!s3cret"] }
    }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Basic realm=\"warehouse\""] },
    "body": { "error": "invalid_client", "error_description": "Client authentication failed" }
  }
}
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["authorization_code"], "code": ["wc-code-used"] }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "invalid_grant", "error_description": "The code has already been used" }
  }
}
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["password"] }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "unsupported_grant_type", "error_description": "The password grant is not offered" }
  }
}
```

错误的密钥、被用了两次的 code，以及 password 授权：

```bash status=401,400,400
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=guess'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=authorization_code&code=wc-code-used&client_id=warehouse-web'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=password&username=picker-7&password=secret'
```

只是偶尔发生的失败，例如令牌端点先应答一次 `503` 然后恢复，可用 `times` 和 `priority` 来模拟，
参见 [快速开始](../../../guide/getting-started.md) 中服务器如何挑选应答的部分。

## 提供 discovery、JWKS 和 userinfo

OpenID Connect 客户端通常从读取提供方的 **discovery 文档**开始，即 `/.well-known/openid-configuration`，其中写明了所有其他端点。
提供它时，让每个 URL 都指向本服务器，这样客户端之后的调用也会来到这里：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/.well-known/openid-configuration" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "issuer": "http://localhost:1080",
      "authorization_endpoint": "http://localhost:1080/authorize",
      "token_endpoint": "http://localhost:1080/oauth/token",
      "userinfo_endpoint": "http://localhost:1080/userinfo",
      "jwks_uri": "http://localhost:1080/.well-known/jwks.json",
      "response_types_supported": ["code"],
      "subject_types_supported": ["public"],
      "id_token_signing_alg_values_supported": ["RS256"],
      "scopes_supported": ["openid", "profile", "email", "inventory:read", "inventory:write"],
      "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "none"],
      "grant_types_supported": ["authorization_code", "client_credentials", "refresh_token"],
      "code_challenge_methods_supported": ["S256"]
    }
  }
}'
```

`issuer` 必须是客户端配置时使用的地址，也就是它读取该文档的地址；运行在容器中、以另一个名称访问服务器的客户端，需要在这里填那个名称。

位于 `jwks_uri` 的密钥集列出了签署 ID 令牌所用的公钥。只需要该端点存在的客户端，接受任何格式正确的密钥：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/.well-known/jwks.json" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "keys": [{
        "kty": "RSA",
        "use": "sig",
        "alg": "RS256",
        "kid": "warehouse-key-1",
        "e": "AQAB",
        "n": "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw"
      }]
    }
  }
}'
```

userinfo 端点向带有 bearer 令牌的调用方返回已登录用户的声明：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/userinfo",
    "headers": { "Authorization": ["Bearer .+"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "sub": "picker-7",
      "name": "Pat Picker",
      "email": "pat@example.com",
      "email_verified": true
    }
  }
}'
```

```bash
curl -s http://localhost:1080/.well-known/openid-configuration
curl -s http://localhost:1080/userinfo -H 'Authorization: Bearer wc-access-1'
```

> [!TIP]
> 校验 ID 令牌签名的客户端，需要一个其私钥签署了这些令牌的密钥集。与其自己生成密钥对并为令牌签名，不如使用下面的内置提供方。

### 一次调用搭起完整的提供方

`PUT /mockserver/oidc` 会在本服务器上创建一个完整的 OpenID Connect 提供方：discovery、密钥集、令牌、授权、userinfo、introspection、
撤销、登出和设备授权端点，令牌由提供方生成并发布的密钥签名。它的端点同样是期望，添加在服务器已有期望之后，先匹配到的先应答；
请先清除手工构建的那些，否则它们会抢先应答：

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/.well-known/.*" }'
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/userinfo" }'
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{}'
```

它的令牌端点是 `/token`，其令牌可用它的密钥集校验：

```bash
curl -s -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory:read'
curl -s http://localhost:1080/.well-known/jwks.json
```

[模拟 OIDC / OAuth2 提供方](../../../guide/oidc-provider.md) 介绍了它的端点、声明、签名密钥和算法，以及让它拒绝请求的各种开关。

## 匹配是如何工作的

本页用到的字段，都是期望的 `httpRequest` 的一部分：

| 要匹配 | 写法 | 匹配的内容 |
| --- | --- | --- |
| 令牌请求的表单字段 | `"body": { "type": "PARAMETERS", "parameters": { "grant_type": ["client_credentials"] } }` | 含有所列每个字段的 URL 编码正文；其他字段、字段顺序和 `Content-Type` 都被忽略 |
| 按模式匹配字段 | `"code_verifier": ["[A-Za-z0-9._~-]{43,128}"]` | 被该正则表达式完整匹配的值 |
| 值为其他任何内容的字段 | `"client_secret": ["!s3cret"]` | 字段存在但值不同 |
| 某个确切的令牌 | `"headers": { "Authorization": ["Bearer wh-token-1"] }` | 该请求头的值 |
| 任何 bearer 令牌 | `"headers": { "Authorization": ["Bearer .+"] }` | 非空的 bearer 令牌 |
| 没有 `Authorization` 头 | `"headers": { "!Authorization": [".*"] }` | 没有该请求头的请求 |
| 令牌之外的凭据 | `"headers": { "Authorization": ["!Bearer wh-token-1"] }` | 该请求头存在但值不同 |
| Basic 客户端凭据 | `"headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] }` | Base64 编码的 `client_id:client_secret` |
| `/authorize` 的查询参数 | `"queryStringParameters": { "client_id": ["warehouse-web"] }` | 解码后的参数；其他参数被忽略 |
| JWT 的声明 | `"jwt": { "claims": { "scope": ".*inventory:write.*" } }` | 声明匹配的 bearer JWT；不校验签名 |

`jwt` 匹配器的字段：

| 字段 | 匹配的内容 | 默认值 |
| --- | --- | --- |
| `claims` | 每个指定的声明，按确切值或正则表达式；`!` 表示取反 | 无 |
| `issuer` | `iss` 声明 | 不检查 |
| `audience` | `aud` 声明 | 不检查 |
| `algorithm` | 令牌头中的 `alg` | 不检查 |
| `header` | 读取令牌所用的请求头 | `authorization` |
| `scheme` | 该请求头中令牌之前的前缀 | `Bearer` |

令牌中没有的声明、issuer、audience 或算法不会匹配，除非该条件被取反（`"!admin"`）：被取反的条件在值不存在时匹配。

多个期望匹配同一个请求时，`priority` 最高的应答；优先级相同的，最早创建的应答。`times` 限制期望应答的次数；用尽之后，由下一个匹配的期望应答。

## 接下来读什么

| 想做的事 | 阅读 |
| --- | --- |
| 搭起一个带有可校验的签名令牌的提供方 | [模拟 OIDC / OAuth2 提供方](../../../guide/oidc-provider.md) |
| 匹配请求中的其他任何内容 | [创建期望](creating-expectations.md) |
| 根据请求构建应答 | [响应模板](../../../guide/response-templates.md) |
| 通过 HTTPS 提供令牌端点 | [HTTPS 与 TLS](../../../guide/tls.md) |
| 让浏览器应用从另一个 origin 调用令牌端点 | [CORS](cors.md) |
| 要求服务器自己的 REST API 带 JWT | [控制面认证](control-plane-auth.md) |
