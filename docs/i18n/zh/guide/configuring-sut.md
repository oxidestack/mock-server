# 配置被测系统

<!-- languages:begin -->
[English](../../../guide/configuring-sut.md) · [Русский](../../ru/guide/configuring-sut.md) · **中文** · [Español](../../es/guide/configuring-sut.md)
<!-- languages:end -->
<!-- translation of docs/guide/configuring-sut.md: 28ad08e115e2 -->

要记录或验证你的代码发出的内容，它的请求必须到达 mock-server。本页说明如何把请求送过去：要么让代码把服务器当作该服务来访问，要么把服务器设为
HTTP 客户端、JVM 或整台机器的代理。它延续[代理入门](proxy.md)中的订单服务，其发往 `localhost:8081` 上库存服务的请求应当经过 `localhost:1080` 上的服务器。

## 选择流量如何到达

```mermaid
flowchart TD
    accTitle: 选择被测代码如何到达 mock-server
    Q1{能否更改代码所访问的地址？} -->|能| PF[端口转发：访问服务器而不是服务]
    Q1 -->|不能| Q2{客户端或其运行时是否支持代理设置？}
    Q2 -->|HTTP 代理| WP[Web 代理，HTTP 和 HTTPS]
    Q2 -->|仅 SOCKS| SP[SOCKS 代理]
    Q2 -->|都不支持| HOSTS[端口转发，并添加 /etc/hosts 条目]
```

这三种方式都由服务器的同一个端口同时提供：

| | 端口转发 | Web 代理 | SOCKS 代理 |
| --- | --- | --- | --- |
| 客户端要改什么 | 它访问的地址 | 它的 HTTP 代理设置 | 它的 SOCKS 设置 |
| 每个服务器可对应的服务数 | 一个 | 任意个 | 任意个 |
| HTTPS | 客户端通过 TLS 访问服务器 | 通过 `CONNECT` 建立隧道 | 通过 SOCKS 建立隧道 |
| 典型用途 | 配置中的服务 URL | HTTP 客户端、JVM、浏览器 | JVM 或整台机器，每个套接字 |

无论选哪种，期望（expectation）始终优先：与某个期望匹配的请求由它应答，只有其余请求才会到达真实服务。

## 端口转发

服务器把没有任何期望匹配的每个请求转发到一个固定的服务。启动时给出该服务的地址：

```sh
mock-server proxy -p 1080 --to localhost:8081
```

`--to` 设置属性 `proxyRemoteHost` 和 `proxyRemotePort`，镜像和启动服务器的其他方式同样接受它们（[配置](configuration.md)）：

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_REMOTE_HOST=host.docker.internal -e MOCKSERVER_PROXY_REMOTE_PORT=8081 \
  quay.io/oxidestack/mock-server:9.3.0
```

然后让代码在原来访问 `http://localhost:8081` 的地方访问 `http://localhost:1080`：修改其配置中的基础 URL；或者在地址固定时，在 `/etc/hosts` 中添加一行，
把服务的名称指向运行服务器的机器，并让服务器监听代码所访问的端口。控制面仍在 `/mockserver/` 之下，所以测试在同一个地址上设置期望和验证。

一个服务器只转发到一个服务。若有多个服务，请每个服务运行一个服务器，或使用 [proxyPass 映射](configuration.md)，它按路径前缀转发。

## Web 代理

设置了 HTTP 代理的客户端会把每个请求连同服务的完整 URL 发给服务器，由服务器转发过去。对于 HTTPS，客户端用 `CONNECT` 打开一条隧道，服务器用它自己签发的证书读取隧道内的流量；
客户端必须信任服务器的证书颁发机构（CA），见[信任服务器的 CA](#信任服务器的-ca)。
在 HTTP/2 流内发送的 `CONNECT` 以同样方式处理：服务器返回 `200`，该流承载隧道，代理认证与 HTTP/1.1 的 `CONNECT` 相同。

### 命令行工具和运行时

大多数工具从选项或环境变量 `HTTP_PROXY` 和 `HTTPS_PROXY` 获取代理：

```bash nocheck
curl -x http://localhost:1080 http://localhost:8081/inventory/42
export HTTP_PROXY=http://localhost:1080 HTTPS_PROXY=http://localhost:1080
```

（示例检查时 8081 端口上没有服务，所以不运行这个代码块。）请确认你的运行时如何对待本地地址：Go 的 `net/http` 从不代理发往 `localhost` 或回环地址的请求，
而 `NO_PROXY` 会对它所列出的主机关闭代理。

### 整个 JVM

启动 JVM 时设置 JDK 的代理属性：

```text
-Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080
-Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080
-Dhttp.nonProxyHosts=
```

之后 `HttpURLConnection`、`java.net.http.HttpClient` 以及每个询问默认 `ProxySelector` 的库都会使用该服务器。JDK 默认对 `localhost` 和 `127.*` 不走代理；
把 `http.nonProxyHosts` 设为空即可关闭这一点，服务在你本机运行时就需要这样做。带有自己连接代码的客户端（Apache HttpClient、Jetty、Reactor Netty）会忽略这些属性，
除非另行指定，它们的配置方法见下文。

### Java 内置客户端

`java.net.http.HttpClient`，自 Java 11 起：

```java
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.http.HttpClient;

HttpClient client = HttpClient.newBuilder()
    .proxy(ProxySelector.of(new InetSocketAddress("localhost", 1080)))
    .build();
```

`HttpURLConnection`：

```java
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.URL;

Proxy proxy = new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080));
HttpURLConnection connection =
    (HttpURLConnection) new URL("http://localhost:8081/inventory/42").openConnection(proxy);
```

### Apache HttpClient

构建器以主机的形式接受代理，4 和 5 版本都一样：

```java
import org.apache.http.HttpHost;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;

CloseableHttpClient client = HttpClients.custom()
    .setProxy(new HttpHost("localhost", 1080))
    .build();
```

在 5 版本中，这些类位于 `org.apache.hc.core5.http.HttpHost` 和 `org.apache.hc.client5.http.impl.classic`。

### Spring RestTemplate

默认的请求工厂接受一个 `java.net.Proxy`：

```java
import java.net.InetSocketAddress;
import java.net.Proxy;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
factory.setProxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080)));
RestTemplate restTemplate = new RestTemplate(factory);
```

基于 Apache HttpClient 构建的 `RestTemplate` 通过 `HttpComponentsClientHttpRequestFactory` 使用上面的客户端。

### Spring WebClient

基于 Reactor Netty 的 `WebClient` 在 Netty 客户端上设置代理：

```java
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;
import reactor.netty.transport.ProxyProvider;

HttpClient httpClient = HttpClient.create()
    .proxy(proxy -> proxy.type(ProxyProvider.Proxy.HTTP).host("localhost").port(1080));

WebClient webClient = WebClient.builder()
    .clientConnector(new ReactorClientHttpConnector(httpClient))
    .baseUrl("http://localhost:8081")
    .build();
```

对于 HTTPS，在 Netty 客户端上添加 `.secure(ssl -> ssl.sslContext(sslContext))`，其中 `SslContext` 来自 Netty 的
`SslContextBuilder.forClient().trustManager(new File("mock-server-ca.pem")).build()`。

### Google HTTP Client

`NetHttpTransport` 接受一个 `java.net.Proxy`：

```java
import com.google.api.client.http.HttpRequestFactory;
import com.google.api.client.http.javanet.NetHttpTransport;
import java.net.InetSocketAddress;
import java.net.Proxy;

NetHttpTransport transport = new NetHttpTransport.Builder()
    .setProxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080)))
    .build();
HttpRequestFactory requestFactory = transport.createRequestFactory();
```

### Jetty HttpClient

```java
import org.eclipse.jetty.client.HttpClient;
import org.eclipse.jetty.client.HttpProxy;

HttpClient httpClient = new HttpClient();
httpClient.getProxyConfiguration().addProxy(new HttpProxy("localhost", 1080));
httpClient.start();
```

Jetty 9 用 `getProxyConfiguration().getProxies().add(...)` 添加代理。

### Jersey 客户端

Jersey 的代理设置需要支持它的连接器，例如 Apache 连接器：

```java
import javax.ws.rs.client.Client;
import javax.ws.rs.client.ClientBuilder;
import org.glassfish.jersey.apache.connector.ApacheConnectorProvider;
import org.glassfish.jersey.client.ClientConfig;
import org.glassfish.jersey.client.ClientProperties;

ClientConfig config = new ClientConfig()
    .connectorProvider(new ApacheConnectorProvider())
    .property(ClientProperties.PROXY_URI, "http://localhost:1080");
Client client = ClientBuilder.newClient(config);
```

在 Jakarta EE 上，`ClientBuilder` 和 `Client` 位于 `jakarta.ws.rs.client`。

### AsyncHttpClient

```java
import static org.asynchttpclient.Dsl.asyncHttpClient;
import static org.asynchttpclient.Dsl.config;
import static org.asynchttpclient.Dsl.proxyServer;

import org.asynchttpclient.AsyncHttpClient;

AsyncHttpClient client = asyncHttpClient(config().setProxyServer(proxyServer("localhost", 1080)));
```

### Mac 及其浏览器

macOS 会把 Safari、Chrome 以及所有使用系统设置的应用的流量，经由在 **System Settings → Network** 中设置的代理发出：选择网络服务（例如 Wi-Fi），然后
**Details… → Proxies**，并打开

- **Web proxy (HTTP)**，服务器 `localhost`，端口 `1080`；
- **Secure web proxy (HTTPS)**，相同的服务器和端口。

在 macOS 12 及更早版本中，相同的设置位于 **System Preferences → Network → Advanced… → Proxies**。Firefox 有自己的设置，在 **Settings → Network Settings** 下，也可以使用系统的设置。
对于 HTTPS，请把服务器的 CA 添加到钥匙串（或 Firefox 的证书存储）并信任它。

## SOCKS 代理

SOCKS 代理可以承载任何 TCP 连接，因此能接管 JVM 或整台机器的每个套接字。服务器在它的同一个端口上读取 SOCKS4 和 SOCKS5；隧道内部读取 HTTP，HTTPS 的处理与 Web 代理相同。

```bash nocheck
curl --socks5-hostname localhost:1080 http://localhost:8081/inventory/42
```

### 整个 JVM，经由 SOCKS

```text
-DsocksProxyHost=localhost -DsocksProxyPort=1080
```

JVM 之后打开的每个没有自带代理的套接字都会经过服务器。

### Java 客户端经由 SOCKS

类型为 `SOCKS` 的 `java.net.Proxy` 在任何接受它的客户端中都有效，例如 `HttpURLConnection` 和 Google HTTP Client 的 `NetHttpTransport`：

```java
Proxy proxy = new Proxy(Proxy.Type.SOCKS, new InetSocketAddress("localhost", 1080));
HttpURLConnection connection =
    (HttpURLConnection) new URL("http://localhost:8081/inventory/42").openConnection(proxy);
```

Apache HttpClient 没有 SOCKS 设置：请注册一个 `ConnectionSocketFactory`，其 `createSocket` 针对该 `proxy` 返回 `new Socket(proxy)`，或使用上面的 JVM 全局属性。

### Mac，经由 SOCKS

在 **System Settings → Network → （该服务） → Details… → Proxies** 中，打开 **SOCKS proxy**，服务器 `localhost`，端口 `1080`。之后每个遵循系统设置的应用都会通过服务器连接。

## 信任服务器的 CA

为了读取 HTTPS，服务器会用由其证书颁发机构签发、针对所请求主机的证书，来应答每个经隧道传来的 TLS 连接。从服务器获取 CA 证书：

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

然后在客户端查找的位置信任它：

| 客户端 | 如何信任 `mock-server-ca.pem` |
| --- | --- |
| `curl` | `--cacert mock-server-ca.pem` |
| Python（`requests`） | `REQUESTS_CA_BUNDLE=mock-server-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=mock-server-ca.pem` |
| 基于 OpenSSL 的工具 | `SSL_CERT_FILE=mock-server-ca.pem` |
| JVM | 包含它的信任库，见下文 |
| macOS 及其浏览器 | Keychain Access：导入它并设为 *Always Trust* |

对于 JVM，把它导入信任库，并让 JVM 指向该信任库：

```sh
keytool -importcert -noprompt -alias mock-server -file mock-server-ca.pem \
  -keystore mock-server-truststore.p12 -storepass changeit
java -Djavax.net.ssl.trustStore=mock-server-truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit ...
```

内置的 CA 在每份服务器副本中都相同，其私钥是公开的：只在用于测试的机器上信任它。`mock-server run --proxy-setup` 会生成服务器自己的 CA，并打印上面这些变量，可直接粘贴使用；
[TLS](tls.md) 涵盖所有证书设置。

## 检查是否生效

像被测代码那样发送一个请求，然后询问服务器它看到了什么：

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/.*" }'
```

空列表（`[]`）表示请求没有经过服务器：客户端绕过了代理（`localhost` 例外、`NO_PROXY`），或者它访问的是另一个地址。请继续阅读[调试被代理的流量](debugging-proxied-traffic.md)。
