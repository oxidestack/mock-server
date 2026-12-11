# 模拟 SAML 身份提供者

<!-- languages:begin -->
[English](../../../guide/saml.md) · [Русский](../../ru/guide/saml.md) · **中文** · [Español](../../es/guide/saml.md)
<!-- languages:end -->
<!-- translation of docs/guide/saml.md: c3c1355d97a6 -->

使用 SAML 2.0 登录用户的应用是**服务提供者**（service provider）：它把用户的浏览器送到**身份提供者**（identity provider），
并接受浏览器带回来的已签名断言（assertion）。一个请求 `PUT /mockserver/saml` 就能让 mock-server 成为这样的身份提供者。它发布带有签名证书的元数据，
用你指定的用户签发断言来响应单点登录，并响应单点注销。你的服务提供者会像验证真实提供者那样，对照元数据验证签名。

用它可以在没有真实身份提供者的情况下测试 SAML 应用的登录与注销，也可以测试应用是否会拒绝已过期、发给其他服务提供者或签名被破坏的断言。

```mermaid
sequenceDiagram
    accTitle: 针对模拟身份提供者的单点登录
    accDescr: 浏览器把 AuthnRequest 带给 mock-server，再把已签名的 Response 带回服务提供者。
    participant B as 浏览器
    participant S as 你的服务提供者
    participant M as mock-server
    S->>M: GET /saml/metadata（启动时）
    M-->>S: entity ID、证书、端点
    B->>S: GET /pages/42
    S-->>B: 提交 AuthnRequest 的表单
    B->>M: POST /saml/sso (SAMLRequest, RelayState)
    M-->>B: 提交已签名 Response 的表单
    B->>S: POST /saml/acs (SAMLResponse, RelayState)
    S-->>B: 已登录，返回 /pages/42
```

本页示例让用户 Ada 登录团队 wiki，它是位于 `https://wiki.example.com` 的服务提供者。

## 创建身份提供者

发送提供者的配置。所有字段都是可选的：空请求体会得到一个使用[配置](#配置)表中默认值的可用提供者，其服务提供者是 `http://localhost:8080` 上的应用。
下面的例子写明了 wiki 的端点、用户和两个属性：

<!-- tabs -->

**Java**

```java
import java.util.Map;

import org.mockserver.client.MockServerClient;
import org.mockserver.saml.SamlProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.mockSamlProvider(
    new SamlProviderConfiguration()
        .setSpEntityId("https://wiki.example.com/saml/metadata")
        .setAssertionConsumerServiceUrl("https://wiki.example.com/saml/acs")
        .setSpSingleLogoutServiceUrl("https://wiki.example.com/saml/slo")
        .setSubjectNameId("ada@example.com")
        .setAttributes(Map.of("displayName", "Ada Lovelace", "groups", "editors"))
);
```

**JavaScript**

```javascript
// mockserver-client 没有针对提供者的调用：通过 HTTP 发送配置
await fetch('http://localhost:1080/mockserver/saml', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    spEntityId: 'https://wiki.example.com/saml/metadata',
    assertionConsumerServiceUrl: 'https://wiki.example.com/saml/acs',
    spSingleLogoutServiceUrl: 'https://wiki.example.com/saml/slo',
    subjectNameId: 'ada@example.com',
    attributes: { displayName: 'Ada Lovelace', groups: 'editors' },
  }),
});
```

**Python**

```python
import requests

# Python 客户端没有针对提供者的调用：通过 HTTP 发送配置
requests.put(
    "http://localhost:1080/mockserver/saml",
    json={
        "spEntityId": "https://wiki.example.com/saml/metadata",
        "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
        "spSingleLogoutServiceUrl": "https://wiki.example.com/saml/slo",
        "subjectNameId": "ada@example.com",
        "attributes": {"displayName": "Ada Lovelace", "groups": "editors"},
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/saml -d '{
  "spEntityId": "https://wiki.example.com/saml/metadata",
  "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
  "spSingleLogoutServiceUrl": "https://wiki.example.com/saml/slo",
  "subjectNameId": "ada@example.com",
  "attributes": { "displayName": "Ada Lovelace", "groups": "editors" }
}'
```

<!-- /tabs -->

服务器返回 `201 Created` 以及它添加的期望（expectation）；Java 客户端把它们作为 `Expectation[]` 返回：

| 期望 `id` | 请求 | 它的响应 |
| --- | --- | --- |
| `saml.metadata` | `GET /saml/metadata` | 身份提供者的元数据 |
| `saml.sso` | `/saml/sso`，任意方法 | 单点登录：一个把已签名的 `Response` 提交给服务提供者的表单 |
| `saml.slo` | `/saml/logout`，任意方法 | 单点注销：一个提交已签名 `LogoutResponse` 的表单 |

## 让你的服务提供者指向它

把元数据 URL 交给你的服务提供者。元数据写明了身份提供者的 entity ID、签名证书、name ID 格式，以及单点登录和注销端点，两者都使用 HTTP-POST 绑定：

```bash
curl -s http://localhost:1080/saml/metadata
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="http://localhost:1080/saml/idp">
  <md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo>
        <ds:X509Data>
          <ds:X509Certificate>MIIDSjCCAjKgAwIBAgIIA/TxV1BtVecwDQYJ...</ds:X509Certificate>
        </ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="http://localhost:1080/saml/logout"/>
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="http://localhost:1080/saml/sso"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>
```

端点地址由 entity ID 即 `idpEntityId` 构造，其默认值是 `http://localhost:1080/saml/idp`。当服务器不在 `localhost:1080` 上时（例如容器使用了 Docker 选定的端口），
请把 `idpEntityId` 设为你的服务提供者访问它所用的地址（`http://localhost:32768/saml/idp`），否则浏览器会被送到错误的地方。

在 Spring Boot 中，relying party 注册只需要元数据：

```yaml
spring:
  security:
    saml2:
      relyingparty:
        registration:
          wiki:
            entity-id: https://wiki.example.com/saml/metadata
            assertingparty:
              metadata-uri: http://localhost:1080/saml/metadata
```

## 让用户登录

浏览器把服务提供者的 `AuthnRequest` 作为 `SAMLRequest` 参数带到 `/saml/sso`，放在查询字符串或表单请求体中，同时带上服务提供者选定的 `RelayState`。这里没有登录页面：
服务器立刻返回一个 HTML 页面，其表单会把已签名的 `Response` 提交给 assertion consumer service，并自动提交。

下面这段代码扮演浏览器：发送一个最小的 `AuthnRequest`，从表单中取出 `SAMLResponse` 并解码：

```bash
AUTHN_REQUEST=$(printf '%s' '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"
  ID="_req-7f3a" Version="2.0" IssueInstant="2026-12-01T10:00:00Z"/>' | base64 | tr -d '\n')

curl -s -X POST http://localhost:1080/saml/sso \
  --data-urlencode "SAMLRequest=$AUTHN_REQUEST" --data-urlencode "RelayState=/pages/42" \
  | sed -n 's/.*name="SAMLResponse" value="\([^"]*\)".*/\1/p' \
  | base64 -d | sed 's/></>\n</g'
```

```text
<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" Destination="https://wiki.example.com/saml/acs" ID="_9e19d623-86c1-4daa-ae26-a3be56d59ad7" InResponseTo="_req-7f3a" IssueInstant="2026-12-01T22:01:36Z" Version="2.0">
<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">http://localhost:1080/saml/idp</saml:Issuer>
<samlp:Status>
<samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/>
</samlp:Status>
<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_6bebf6f2-44d4-4c57-b158-4580f000a0b6" IssueInstant="2026-12-01T22:01:36Z" Version="2.0">
<saml:Issuer>http://localhost:1080/saml/idp</saml:Issuer>
<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
  ... SignedInfo over #_6bebf6f2-..., rsa-sha256, SignatureValue, X509Certificate ...
</ds:Signature>
<saml:Subject>
<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">ada@example.com</saml:NameID>
<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">
<saml:SubjectConfirmationData InResponseTo="_req-7f3a" NotOnOrAfter="2026-12-01T23:01:36Z" Recipient="https://wiki.example.com/saml/acs"/>
</saml:SubjectConfirmation>
</saml:Subject>
<saml:Conditions NotBefore="2026-12-01T22:01:36Z" NotOnOrAfter="2026-12-01T23:01:36Z">
<saml:AudienceRestriction>
<saml:Audience>https://wiki.example.com/saml/metadata</saml:Audience>
</saml:AudienceRestriction>
</saml:Conditions>
<saml:AuthnStatement AuthnInstant="2026-12-01T22:01:36Z" SessionIndex="_e258b2eb-25de-4374-b1f5-b07084d24848" SessionNotOnOrAfter="2026-12-01T23:01:36Z">
<saml:AuthnContext>
<saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef>
</saml:AuthnContext>
</saml:AuthnStatement>
<saml:AttributeStatement>
<saml:Attribute Name="displayName" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">
<saml:AttributeValue>Ada Lovelace</saml:AttributeValue>
</saml:Attribute>
<saml:Attribute Name="groups" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">
<saml:AttributeValue>editors</saml:AttributeValue>
</saml:Attribute>
</saml:AttributeStatement>
</saml:Assertion>
</samlp:Response>
```

服务提供者要检查的内容都在这里：

- **签名**覆盖断言，是使用排他规范化的封装式（enveloped）XML 签名，并携带元数据所发布的证书。外层的 `Response` 没有签名。
- **`InResponseTo`**，在 `Response` 和主体确认中，是 `AuthnRequest` 的 `ID`。请求可以是纯 base64（HTTP-POST 绑定），也可以先 deflate 压缩再 base64（HTTP-Redirect 绑定）。
  没有 `SAMLRequest`，或者其 `ID` 无法读取时，响应不带 `InResponseTo`，就像一个主动发起的响应。
- **受众**是 `spEntityId`，**接收方**和 `Destination` 是 `assertionConsumerServiceUrl`。`AuthnRequest` 自己的 assertion consumer URL（如果写了）不会被使用。
- **有效期**从签发时刻开始，`sessionDurationSeconds` 秒之后结束，作用于条件、主体确认和会话。

表单还带有收到的 `RelayState`，让服务提供者可以把用户送回他们请求的页面。每个请求都会得到新的响应和新的 ID。

## 让用户注销

单点注销的方式相同：浏览器把服务提供者的 `LogoutRequest` 带到 `/saml/logout`，响应是一个表单，把 `LogoutResponse` 连同 `RelayState` 提交给
`spSingleLogoutServiceUrl`。整个 `LogoutResponse` 都已签名，状态为 `Success`，`InResponseTo` 是请求的 `ID`：

```bash
LOGOUT_REQUEST=$(printf '%s' '<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"
  ID="_logout-1" Version="2.0"/>' | base64 | tr -d '\n')

curl -s -X POST http://localhost:1080/saml/logout \
  --data-urlencode "SAMLRequest=$LOGOUT_REQUEST" --data-urlencode "RelayState=/" \
  | grep -E 'action=|RelayState'
```

```text
<form method="post" action="https://wiki.example.com/saml/slo">
<input type="hidden" name="RelayState" value="/"/>
```

若不想要单点注销，把 `sloServiceUrl` 设为 `null`：元数据就不再声明注销服务，提供者也不会添加 `saml.slo` 期望。

## 测试失败路径

三个设置会让提供者签发你的服务提供者必须拒绝的响应，从而测试它确实会拒绝。每个设置都作用于提供者签发的每个响应：

| 设置 | 断言哪里出错 |
| --- | --- |
| `expiredAssertion` | 条件、主体确认和会话中的 `NotOnOrAfter` 比签发时刻早一小时 |
| `wrongAudience` | 受众是在 `spEntityId` 后面追加 `/wrong-audience` |
| `tamperedSignature` | 断言签名值的第一个字符被改动，因此验证不通过 |

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/saml -d '{
  "spEntityId": "https://wiki.example.com/saml/metadata",
  "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
  "subjectNameId": "ada@example.com",
  "wrongAudience": true
}'

curl -s http://localhost:1080/saml/sso \
  | sed -n 's/.*name="SAMLResponse" value="\([^"]*\)".*/\1/p' \
  | base64 -d | sed 's/></>\n</g' | grep '<saml:Audience>'
```

```text
<saml:Audience>https://wiki.example.com/saml/metadata/wrong-audience</saml:Audience>
```

你的服务提供者对这些响应的每次提交都应返回错误，并让用户保持未登录状态。

## 提供者如何工作

### 一次只有一个提供者

每次 `PUT /mockserver/saml` 都以相同的固定 id 添加它的期望，所以第二次调用会替换第一个提供者。[重置](clearing-and-resetting.md)会移除提供者及其期望。
创建时不带单点注销的提供者，会让先前提供者的 `saml.slo` 期望留在原处，它随后会返回 `404`：切换前先重置，或者按 id 清除它。

### 签名凭据

如果没有提供，服务器每次调用都会为 `signingAlgorithm` 生成一对密钥和一份自签名证书，有效期从一天前开始，共十年。
这样，保存了先前提供者元数据的服务提供者手里的证书就不再能通过验证：让它重新读取元数据，或者自己提供凭据，使其在多次调用和重启之间保持不变：

- `signingPrivateKeyPem`：私钥，PEM；
- `signingCertificatePem`：其证书，PEM，元数据和每个签名都携带它。

两者都需要；只给一个会被忽略，并生成新的凭据。无法读取的 PEM 会使调用以 `500` 失败。算法必须与密钥相符：RSA 密钥用 `RS256`、`RS384` 或 `RS512`；
EC 密钥用 `ES256`、`ES384` 或 `ES512`。不属于这些的算法按 `RS256` 处理。

## 配置

`PUT /mockserver/saml` 的请求体；所有字段都是可选的。[API 参考](api.md)中有其 schema。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `idpEntityId` | `http://localhost:1080/saml/idp` | 身份提供者的 entity ID，即每条消息的 `Issuer`；相对的端点路径按它的协议、主机和端口解析 |
| `metadataUrl` | `/saml/metadata` | 元数据端点的路径 |
| `ssoServiceUrl` | `/saml/sso` | 单点登录端点的路径 |
| `sloServiceUrl` | `/saml/logout` | 单点注销端点的路径；`null` 表示不提供单点注销 |
| `spEntityId` | `http://localhost:8080/saml/sp` | 服务提供者的 entity ID：断言的受众 |
| `assertionConsumerServiceUrl` | `http://localhost:8080/saml/acs` | `Response` 提交到的地址：它的 `Destination` 和接收方 |
| `spSingleLogoutServiceUrl` | `http://localhost:8080/saml/slo` | `LogoutResponse` 提交到的地址 |
| `subjectNameId` | `mock-user@example.com` | 用户：主体的 `NameID` |
| `nameIdFormat` | `urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress` | `NameID` 的 `Format`，同样出现在元数据中 |
| `attributes` | 无 | 断言的属性，每个属性一个名称和一个值 |
| `sessionDurationSeconds` | `3600` | 断言和会话的有效时长 |
| `signingAlgorithm` | `RS256` | `RS256`、`RS384`、`RS512`、`ES256`、`ES384` 或 `ES512` |
| `signingPrivateKeyPem`, `signingCertificatePem` | 自动生成 | 签名凭据（[签名凭据](#签名凭据)） |
| `expiredAssertion` | `false` | 签发已过期的断言 |
| `wrongAudience` | `false` | 签发面向其他受众的断言 |
| `tamperedSignature` | `false` | 签发签名无法通过验证的断言 |

## 接下来读什么

| 想要 | 阅读 |
| --- | --- |
| 改为模拟 OpenID Connect 提供者 | [模拟 OpenID Connect 提供者](oidc-provider.md) |
| 模拟身份提供者推送用户的用户配置 API | [SCIM](../../../guide/scim.md) |
| 在仪表盘中创建提供者 | [仪表盘](dashboard.md) |
| 为每次测试运行启动一个服务器，端口由 Docker 选定 | [Testcontainers](../../../guide/testcontainers.md) |
