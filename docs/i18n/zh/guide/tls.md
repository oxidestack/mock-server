# TLS 与 HTTPS

<!-- languages:begin -->
[English](../../../guide/tls.md) · [Русский](../../ru/guide/tls.md) · **中文** · [Español](../../es/guide/tls.md)
<!-- languages:end -->
<!-- translation of docs/guide/tls.md: da5875f78d94 -->

mock-server 在与 HTTP 相同的端口上提供 HTTPS，因此调用 `https://` 地址上某个服务的代码可以改为调用该服务器。本页介绍如何让你的客户端信任服务器的证书、
如何要求客户端证书、如何按每个客户端的证书分别应答，以及服务器如何与它所转发的真实服务进行 TLS 通信。

```mermaid
flowchart LR
    accTitle: mock-server 周围使用 TLS 的位置
    accDescr: 你的代码通过 TLS 连接 mock-server，并信任签发其证书的 CA；mock-server 通过 TLS 连接它所转发的服务，并决定信任它们的哪些证书。
    C["你的代码"] -->|"HTTPS、服务器的证书，可选的你的客户端证书"| M["mock-server，端口 1080"]
    M -->|"转发或代理时使用 HTTPS"| U["真实服务"]
```

示例围绕通过 `https://payments.example.com` 上的支付服务、使用 `POST /charges` 给银行卡扣款的代码展开。

## 通过 HTTPS 调用服务器

模拟支付服务：

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/charges" },
  "httpResponse": { "statusCode": 201, "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}" }
}'
```

在同一个端口上通过 HTTPS 调用它。这第一次尝试中，`-k` 告诉 curl 不要检查证书：

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

服务器通过前几个字节识别 TLS 连接，并用它自己生成、由它的**证书颁发机构**（CA）签发的证书来应答。客户端提出时会协商 HTTP/2。控制面也可以通过 HTTPS 使用：
每个 `/mockserver/` 路径在 `https://` 上与在 `http://` 上一样应答。

服务器总是自己终结 TLS。当它代理 HTTPS 时，会解密请求，对其进行匹配和记录，并向真实服务打开一个新的 TLS 连接：它需要看到请求才能匹配。
加密流量不会被直通。

## 信任服务器的证书

你的客户端一旦信任了签发服务器证书的 CA，就会接受该证书。向服务器索取这个 CA：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration
```

```jsonc
{
  "caCertificatePath" : "/work/mockserver-ca.pem",
  "caCertificatePem" : "-----BEGIN CERTIFICATE-----\nMIIDqDCCApCgAwIBAgIEPhwe6TANBgkq...",
  "httpsProxy" : "http://localhost:1080",
  "environmentVariables" : { "unix" : "export HTTPS_PROXY=http://localhost:1080\n...", "powershell" : "..." },
  "usingDefaultCa" : true,
  "warning" : "The default CA private key is published ..."
}
```

服务器在启动时还会把证书写入其工作目录中的 `mockserver-ca.pem`，并在日志中记录位置。带上 `Accept: text/plain` 时，同一个端点以 `HTTPS_PROXY`、`NODE_EXTRA_CA_CERTS`、
`SSL_CERT_FILE` 和 `REQUESTS_CA_BUNDLE` 的 `export` 行应答，可直接粘贴到 shell 中。给 curl 提供 CA 后，它会检查证书：

```bash status=200,201
curl -s --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://localhost:1080/charges
```

如何给每种客户端提供 CA：

| 客户端 | 信任 CA 的方式 |
| --- | --- |
| curl | `--cacert mockserver-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem` |
| Python `requests` | `REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem` |
| 基于 OpenSSL 的工具、Go、Ruby | `SSL_CERT_FILE=/path/to/mockserver-ca.pem`（这会替换该进程的系统根证书） |
| 整个 JVM | `keytool -importcert -noprompt -alias mock-server-ca -file mockserver-ca.pem -keystore "$JAVA_HOME/lib/security/cacerts" -storepass changeit` |
| 单个 Java HTTP 客户端 | 由该文件构建的 `SSLContext`，见下 |
| 操作系统 | 其证书存储，仅限使用你自己的 CA（[见下](#使用你自己的-ca)） |

在 Java 中，构建一个包含该 CA 的信任库，把它的 `SSLContext` 交给那个调用服务器的客户端，JVM 的其余部分保持不变：

```java
import java.io.FileInputStream;
import java.net.http.HttpClient;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;

KeyStore trustStore = KeyStore.getInstance(KeyStore.getDefaultType());
trustStore.load(null, null);
try (FileInputStream pem = new FileInputStream("mockserver-ca.pem")) {
    trustStore.setCertificateEntry("mock-server-ca", CertificateFactory.getInstance("X.509").generateCertificate(pem));
}
TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
trust.init(trustStore);
SSLContext sslContext = SSLContext.getInstance("TLS");
sslContext.init(null, trust.getTrustManagers(), null);

HttpClient http = HttpClient.newBuilder().sslContext(sslContext).build();
```

浏览器不太合适：它们强制执行证书透明度（Certificate Transparency），并固定某些网站的证书，因此即使信任该 CA，也会拒绝许多主机的生成证书。

### 使用你自己的 CA

在你配置之前，服务器使用随它一起提供的 CA 来签发，每一份副本都相同，其私钥是公开的：`usingDefaultCa` 为 `true`，服务器在启动时会发出警告。
对于只在一次测试运行中信任它的客户端，这没有问题。但绝不要把它加入操作系统或浏览器的信任库：否则任何人都可以签发一个证书，
让你的机器对任何网站（包括你的银行）都予以接受。

对于任何更长期的用途，请给服务器一个别人都没有的 CA。可以让它在你保留的目录中创建一次：

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.dynamicallyCreateCertificateAuthorityCertificate=true \
  -Dmockserver.directoryToSaveDynamicSSLCertificate=/var/lib/mock-server/ca \
  -Dmockserver.proactivelyInitialiseTLS=true
```

此后该目录中会有 `CertificateAuthorityCertificate.pem`、`PKCS8CertificateAuthorityPrivateKey.pem` 和 `mockserver-ca.pem`；用同一个目录重启会复用它们，
`usingDefaultCa` 变为 `false`。`proactivelyInitialiseTLS` 会在启动时而不是第一次 TLS 连接时创建它们，并加载你配置的任何密钥和证书，因此错误会立即显现。
`mock-server run --proxy-setup` 用一个标志完成同样的事，并打印用于信任它的 shell 行。

或者通过 `certificateAuthorityCertificate` 和 `certificateAuthorityPrivateKey` 使用你的组织已经在签发的 CA。若要出示固定的服务器证书而不是生成的证书，
请设置 `x509CertificatePath`（证书，其后跟 CA）和 `privateKeyPath`；缺少其中一个时另一个会被忽略，并且 `certificateAuthorityCertificate` 必须是签发它的 CA。
密钥为 PEM 格式，PKCS#8（`BEGIN PRIVATE KEY`）或 PKCS#1（`BEGIN RSA PRIVATE KEY`）。

## 为每个主机名应答

客户端会检查证书是否包含它所连接的主机名。服务器生成的证书起初包含 `localhost`、`127.0.0.1` 和 `0.0.0.0`，并添加它所看到的每个新主机名：

- 在 TLS 握手的服务器名称指示（Server Name Indication）中，因此对新名称的第一次连接就已得到包含它的证书；
- 在请求的 `Host` 头中，或期望的请求匹配器中；
- 在 `sslSubjectAlternativeNameDomains` 和 `sslSubjectAlternativeNameIps` 中。

被测代码可以保留它的真实地址。把该名称指向服务器，它就会得到该名称的证书（示例检查不会运行这个，因为它指明了第二个主机）：

```sh nocheck
curl -s --resolve payments.example.com:1080:127.0.0.1 \
  --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://payments.example.com:1080/charges
```

只从 `Host` 头得知的名称在握手之后才到达：这第一次请求通不过客户端的检查，之后的则可以通过。请预先把这类名称列在 `sslSubjectAlternativeNameDomains` 中。
生成证书的其他设置：

- `sslCertificateDomainName`（默认 `localhost`）是它的通用名称（Common Name）和第一个名称。
- `preventCertificateDynamicUpdate` 阻止它学习名称，并把它保存为 `directoryToSaveDynamicSSLCertificate` 中的 `Certificate.pem` 和 `PKCS8PrivateKey.pem`。
- `maxSubjectAlternativeNames`（默认 `100`）限制它所学习的名称数量，使凭空编造名称的客户端无法让它无限增长；超出上限时，最早学到的名称会被丢弃并给出警告。
  已配置的名称永远不会被丢弃。
- 它的有效期为 `sslCertificateLeafValidityInDays` 天（默认 `397`，在 Apple 平台接受的 825 天之内），并在到期很久之前续期。服务器创建的 CA 有效期为 10 年。

## 要求客户端证书

开启**双向 TLS**（mTLS）后，每个连接都必须出示由你指定的 CA 签发的客户端证书。若只在控制面上要求，请参阅[控制面认证](control-plane-auth.md)。

### 创建 CA 和客户端证书

同一个 CA 可以同时签发服务器的证书和客户端的证书。使用 OpenSSL：

```sh nocheck
# CA
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Payments Test CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -keyout ca-key.pem -out ca.pem

# 结账服务的客户端证书
openssl req -newkey rsa:2048 -nodes -subj "/CN=checkout" -keyout checkout-key.pem -out checkout.csr
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=clientAuth\n' > client.ext
openssl x509 -req -in checkout.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 365 \
  -extfile client.ext -out checkout.pem
```

CFSSL 或你所在组织的 PKI 同样可行；关键在于这些文件：CA 证书，以及每个客户端的证书和 PKCS#8 或 PKCS#1 密钥。如果客户端需要 PKCS#8，
请用 `openssl pkcs8 -topk8 -inform PEM -in key.pem -out key-pkcs8.pem -nocrypt` 转换 PKCS#1 密钥。

### 以 mTLS 启动服务器

```sh nocheck
docker run --rm -p 1080:1080 -v "$PWD:/certs:ro" \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY=/certs/ca-key.pem \
  quay.io/oxidestack/mock-server:9.2.1
```

这里服务器也用你的 CA 签发它自己的证书，因此客户端对两个方向都只信任一个 CA。然后：

```sh nocheck
curl --cacert ca.pem --cert checkout.pem --key checkout-key.pem -X POST https://localhost:1080/charges
```

- 带有证书时，请求照常处理；现在控制面也需要该证书。
- 没有证书，或证书不是由你的 CA 签发的，TLS 握手失败，curl 报告诸如 `certificate required` 或 `bad certificate` 的告警。服务器把来自每个客户端地址的第一次失败记为带有可能原因的警告，
  之后的失败记在 `DEBUG` 级别。
- 通过纯 HTTP，应答为 `426 Upgrade Required`，并带有 `Upgrade: TLS/1.2, HTTP/1.1`。

### 接受哪些客户端证书

服务器接受由 `tlsMutualAuthenticationCertificateChain` 中的 CA 签发的客户端证书，以及由它自己的 CA 签发的，但随服务器提供的那个 CA 除外：它的私钥是公开的，
因此任何人都可以用它签发证书。当 mTLS 开启而服务器会信任那个 CA 时（既没有证书链也没有自己的 CA，或者该 CA 在证书链中），服务器不会启动；
会导致这种情况的 `PUT /mockserver/configuration` 会得到 `400`，并指明修复办法。以下任何一项都可以解决：

- 如上所述，使用服务器自己的 CA，即 `certificateAuthorityCertificate` 和 `certificateAuthorityPrivateKey`；
- `dynamicallyCreateCertificateAuthorityCertificate=true`；
- 将 `tlsMutualAuthenticationCertificateChain` 设为签发你的客户端证书的 CA；服务器仍使用其自带 CA 时，只信任该证书链。

仅用于一次性的本地测试时，`tlsMutualAuthenticationAllowBundledCa=true` 让 mTLS 信任自带的 CA。此后每当该 CA 成为受信任者时（启动时、配置更改后、每次重建 TLS 上下文时），
服务器都会发出警告，因为任何人用任何名称制作的证书都能通过，并且也满足任何客户端证书匹配器。它只在启动时设置，对 HTTPS 和 HTTP/3 生效。

## 按客户端证书分别应答

期望可以匹配客户端在双向 TLS 中出示的证书，以便对不同的服务给出不同的应答，或检查是哪一个发起了调用。它的 `clientCertificate` 匹配器针对客户端自己的证书检查：

- `subject`：通用名称（Common Name）、整个主题（`CN=checkout`），或任何使用者可选名称（DNS、IP、电子邮件、URI）；
- `issuer`：签发 CA 的通用名称或完整名称；
- `fingerprintSha256`：忽略冒号、空格和字母大小写。

每一项接受字符串、正则表达式，或在其前加 `!` 表示取反。没有客户端证书的请求永远不会匹配 `clientCertificate` 匹配器，而没有该匹配器的期望则匹配任何出示的证书。
该匹配器用于选择期望；它不会开启 mTLS。

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.model.ClientCertificate;

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/charges")
            .withClientCertificate(
                ClientCertificate.clientCertificate()
                    .withSubject("checkout")
                    .withIssuer("Payments Test CA")
            )
    )
    .respond(
        response()
            .withStatusCode(201)
            .withBody("{\"id\": \"ch_2\", \"status\": \"succeeded\", \"channel\": \"checkout\"}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/charges',
    clientCertificate: { subject: 'checkout', issuer: 'Payments Test CA' },
  },
  httpResponse: {
    statusCode: 201,
    body: JSON.stringify({ id: 'ch_2', status: 'succeeded', channel: 'checkout' }),
  },
});
```

**Python**

```python
import json
import urllib.request

# Python 客户端没有客户端证书匹配器的字段：请以 JSON 发送期望
expectation = {
    "httpRequest": {
        "method": "POST",
        "path": "/charges",
        "clientCertificate": {"subject": "checkout", "issuer": "Payments Test CA"},
    },
    "httpResponse": {
        "statusCode": 201,
        "body": json.dumps({"id": "ch_2", "status": "succeeded", "channel": "checkout"}),
    },
}
urllib.request.urlopen(urllib.request.Request(
    "http://localhost:1080/mockserver/expectation",
    data=json.dumps(expectation).encode(),
    method="PUT",
))
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/charges",
    "clientCertificate": { "subject": "checkout", "issuer": "Payments Test CA" }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": "{\"id\": \"ch_2\", \"status\": \"succeeded\", \"channel\": \"checkout\"}"
  }
}'
```

<!-- /tabs -->

在开启 mTLS 的服务器上，结账服务的请求得到这个应答；其他客户端的请求得到[通过 HTTPS 调用服务器](#通过-https-调用服务器)中的那个应答。在没有客户端证书的连接上，如此处所示，
期望永远不会匹配：

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

## 通过 TLS 连接测试代码

每个客户端在被告知时通过 HTTPS 连接，检查服务器的证书，并在服务器要求时出示客户端证书：

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.configuration.ClientConfiguration;

ClientConfiguration configuration = ClientConfiguration.clientConfiguration()
    .controlPlaneTLSMutualAuthenticationRequired(true)
    .controlPlanePrivateKeyPath("checkout-key.pem")
    .controlPlaneX509CertificatePath("checkout.pem")
    .controlPlaneTLSMutualAuthenticationCAChain("ca.pem");

MockServerClient mockServer = new MockServerClient(configuration, "localhost", 1080)
    .withSecure(true);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

// tls = true；CA 检查服务器的证书；这些选项出示客户端证书
const mockServer = mockServerClient('localhost', 1080, '', true, 'ca.pem', {
  clientCertPemFilePath: 'checkout.pem',
  clientKeyPemFilePath: 'checkout-key.pem',
});
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient(
    "localhost",
    1080,
    secure=True,
    ca_cert_path="ca.pem",
    client_cert_path="checkout.pem",
    client_key_path="checkout-key.pem",
)
```

**REST API**

```sh nocheck
curl --cacert ca.pem --cert checkout.pem --key checkout-key.pem \
  -X PUT https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS
```

<!-- /tabs -->

这些需要证书以及用它们启动的服务器，因此示例检查不会运行它们。

Java 客户端根据 JVM 默认的 CA 加上其 `certificateAuthorityCertificate` 属性中的 CA 来检查服务器的证书；对于使用另一个 CA 的服务器，请在运行客户端的 JVM 中把该属性设为那个 CA。
开启控制面 mTLS 后，它只信任 `controlPlaneTLSMutualAuthenticationCAChain` 中的 CA，该证书链此时必须包含签发服务器证书的 CA。它在第一次请求时以 `INFO` 级别记录所使用的 CA。
它用于回调和断点的 WebSocket 以同样的方式检查服务器并出示证书。服务器的转发设置，例如 `forwardProxyTLSX509CertificatesTrustManagerType`，不适用于客户端。

Ruby 客户端通过 HTTPS 连接，并用 CA 检查服务器，但无法出示客户端证书：在 Ruby 必须通过 mTLS 的地方，请使用 `curl` 或反向代理。

```ruby
client = MockServer::Client.new('localhost', 1080, secure: true, ca_cert_path: 'ca.pem')
```

## 通过 HTTPS 转发到服务

当期望转发到某个 `https://` 服务，或服务器代理到它时，服务器是 TLS 客户端。它信任什么由 `forwardProxyTLSX509CertificatesTrustManagerType` 决定：

| 值 | 服务器信任 | 是否检查主机名 |
| --- | --- | --- |
| `ANY`（默认） | 所有证书 | 否 |
| `JVM` | 标准 Java 信任库的根证书，由本服务器自己的 TLS 库检查（[差异](../../../divergences.md)） | 是 |
| `CUSTOM` | `forwardProxyTLSCustomTrustX509Certificates`（一个 PEM 文件）中的 CA | 是 |

`forwardProxyTLSHostnameVerificationEnabled=false` 保留 `JVM` 或 `CUSTOM` 的证书链检查，但跳过主机名检查，适用于证书包含另一个主机名的测试服务。
在对 TLS 进行检查的企业代理之后，请使用 `CUSTOM` 并配上该代理的 CA；`JAVA_OPTS` 对服务器没有影响。

当与服务的 TLS 连接失败时（证书不受信任、主机名错误、服务不支持 TLS 或在握手期间关闭连接、握手慢于 `socketConnectionTimeoutInMillis`），请求以 `502 Bad Gateway` 应答，
原因在响应体中，并作为错误记入日志：

```text
TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...
TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake
```

第二种也是某些服务拒绝某个 TLS 版本或密码套件的表现方式。

### 向服务出示客户端证书

当真实服务要求双向 TLS 时，给服务器一个用于出示的证书：对所有服务使用 `forwardProxyCertificateChain` 和 `forwardProxyPrivateKey`，或对每个主机使用 `forwardProxyClientCertificatesByHost`：

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.forwardProxyClientCertificatesByHost="payments.example.com=/certs/payments-chain.pem;/certs/payments-key.pem,ledger.example.com=/certs/ledger-chain.pem;/certs/ledger-key.pem"
```

未列出的主机（匹配时不区分大小写）得到固定的那一对，若没有，则得到服务器自己生成的证书。如果配置的密钥或证书链不是有效的 PEM，每个经 TLS 的转发都以 `502` 应答，
内容为 `connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`；这样的转发不会重试，也不计入转发熔断器。

## TLS 失败时

| 现象 | 原因与修复 |
| --- | --- |
| 客户端拒绝服务器的证书 | 它不信任服务器的 CA：[信任服务器的证书](#信任服务器的证书)。服务器会在日志中记录失败的握手及其可能的原因。 |
| 对新主机名的第一次请求失败，之后的通过 | 该名称只出现在 `Host` 头中：把它列在 `sslSubjectAlternativeNameDomains` 中。 |
| 连接被重置或管道破裂 | 你的某个证书已过期；客户端与服务器没有共同的 TLS 版本（`tlsProtocols`）；或者它们之间有对 TLS 进行检查的代理，客户端也需要它的 CA。 |
| 只支持 TLS 1.0 或 1.1 的客户端无法连接 | 设置 `tlsProtocols=TLSv1,TLSv1.1,TLSv1.2` 和 `tlsAllowInsecureProtocols=true`：两者缺一不可。 |
| `426 Upgrade Required` | mTLS 已开启：使用 `https://` 和客户端证书。 |
| mTLS 下出现 `bad certificate` 或握手失败 | 客户端证书不是由证书链中的 CA 签发的、已过期，或 curl 缺少 `--cert` 或 `--key`。 |
| 启动时服务器的证书链被拒绝 | `x509CertificatePath` 不是由 `certificateAuthorityCertificate` 签发的，或文件在证书之后缺少 CA（`cat server.pem ca.pem > server-chain.pem`），或密钥为另一种格式：将其转换为 PKCS#8。 |
| Java 客户端失败，提示 `the trustAnchors parameter must be non-empty` | JVM 自己的信任库为空，这在精简镜像中很常见：安装 `ca-certificates-java` 包（Debian、Ubuntu）或 `java-cacerts`（Alpine）。 |

没有 FIPS 140 模式：服务器不对其密码学做任何 FIPS 声明。

## 参考

每个属性都可以设为环境变量、`-Dmockserver.<name>=` 选项或属性文件中的一行（[配置](configuration.md)）。路径指向 PEM 文件。

| 属性 | 环境变量 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | `TLSv1.2,TLSv1.3` | TLS 版本，入站和出站。 |
| `tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | `false` | 当 `tlsProtocols` 列出 TLS 1.0 和 1.1 时予以保留；否则将其移除。 |
| `dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | `false` | 创建一次服务器自己的 CA。 |
| `directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | `.` | 保存该 CA 和固定的生成证书的位置。仅在启动时设置。 |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | 在启动时创建 CA 并加载密钥和证书。 |
| `certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | 自带的 CA | 签发服务器证书的 CA。 |
| `certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | 自带 CA 的密钥 | 它的密钥，PKCS#8 或 PKCS#1。 |
| `x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | 无 | 固定的服务器证书，其后跟 CA。 |
| `privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | 无 | 它的密钥。 |
| `sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | `localhost` | 生成证书的通用名称和第一个名称。 |
| `sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | `localhost` | 它始终包含的主机名。 |
| `sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | `127.0.0.1,0.0.0.0` | 它始终包含的地址。 |
| `preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | `false` | 不学习新名称。 |
| `maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | `100` | 最多学习的名称数。 |
| `sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | `397` | 生成证书的有效期；`0` 或更小表示默认值。 |
| `tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | `false` | 每个连接都要求客户端证书。 |
| `tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | 无 | 签发客户端证书的 CA。在 Java 客户端的 JVM 中，也是它为服务器而信任的 CA，如同负载均衡器的证书。 |
| `tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | `false` | 让 mTLS 信任自带的 CA。不安全；仅在启动时设置。 |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | `ANY` | `ANY`、`JVM` 或 `CUSTOM`。 |
| `forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | 无 | `CUSTOM` 所信任的 CA。 |
| `forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | `true` | 在 `JVM` 和 `CUSTOM` 下检查服务的主机名。 |
| `forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | 无 | 向服务出示的客户端证书。 |
| `forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | 无 | 它的密钥。 |
| `forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | 无 | `host=chain;key` 条目，以逗号分隔。 |

控制面自己的证书设置见[控制面认证](control-plane-auth.md)。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 只在控制面上要求证书、令牌或密码 | [控制面认证](control-plane-auth.md) |
| 作为代理拦截客户端的 HTTPS 流量 | [开始使用代理](proxy.md) |
| 通过 QUIC 提供 HTTP/3 | [HTTP/3](http3.md) |
| 模拟身份提供商的令牌端点 | [OAuth2](oauth2.md) |
