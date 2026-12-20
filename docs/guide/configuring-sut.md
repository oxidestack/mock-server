# Configuring the system under test

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/configuring-sut.md) · [中文](../i18n/zh/guide/configuring-sut.md) · [Español](../i18n/es/guide/configuring-sut.md)
<!-- languages:end -->

To record or verify what your code sends, its requests must reach mock-server. This page shows how to send them there:
by pointing the code at the server as if it were the service, or by setting the server as the proxy of an HTTP client,
a JVM or a whole machine. It continues the order service of [Getting started proxying](proxy.md), whose requests to
the inventory service on `localhost:8081` should pass through the server on `localhost:1080`.

## Choose how the traffic gets there

```mermaid
flowchart TD
    accTitle: Choosing how the code under test reaches mock-server
    Q1{Can you change the address the code calls?} -->|yes| PF[Port forwarding: call the server instead of the service]
    Q1 -->|no| Q2{Does the client or its runtime take a proxy setting?}
    Q2 -->|an HTTP proxy| WP[Web proxy, HTTP and HTTPS]
    Q2 -->|only SOCKS| SP[SOCKS proxy]
    Q2 -->|neither| HOSTS[Port forwarding with an /etc/hosts entry]
```

All three are served on the server's one port, at the same time:

| | Port forwarding | Web proxy | SOCKS proxy |
| --- | --- | --- | --- |
| What the client changes | the address it calls | its HTTP proxy setting | its SOCKS setting |
| Services per server | one | any | any |
| HTTPS | the client calls the server over TLS | tunnelled through `CONNECT` | tunnelled through SOCKS |
| Typical use | a service URL in configuration | an HTTP client, a JVM, a browser | a JVM or a machine, every socket |

Whichever you choose, expectations still come first: a request that one matches is answered by it, and only the rest
reach the real service.

## Port forwarding

The server forwards every request that no expectation matches to one fixed service. Start it with that service's
address:

```sh
mock-server proxy -p 1080 --to localhost:8081
```

`--to` sets the properties `proxyRemoteHost` and `proxyRemotePort`, which the image and the other ways of starting the
server take as well ([Configuration](configuration.md#proxy-remote-host)):

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_REMOTE_HOST=host.docker.internal -e MOCKSERVER_PROXY_REMOTE_PORT=8081 \
  quay.io/oxidestack/mock-server:9.3.0
```

Then make the code call `http://localhost:1080` where it called `http://localhost:8081`: change the base URL in its
configuration, or, when the address is fixed, add a line to `/etc/hosts` that sends the service's name to the machine
the server runs on, and run the server on the port the code calls. The control plane stays under `/mockserver/`, so
tests set expectations and verify on the same address.

One server forwards to one service. For several, run one server per service, or use [proxyPass
mappings](configuration.md#proxypass-mappings), which forward by path prefix.

## Web proxy

A client with an HTTP proxy setting sends each request to the server with the full URL of the service, and the server
forwards it there. For HTTPS, the client opens a tunnel with `CONNECT`, and the server reads the traffic inside it with a
certificate it signs itself; the client must trust the server's certificate authority (CA), as [Trust the server's
CA](#trust-the-servers-ca) shows.
A `CONNECT` sent inside an HTTP/2 stream is served the same way: the server answers `200` and the stream carries the
tunnel, with the same proxy authentication as an HTTP/1.1 `CONNECT`.

### Command-line tools and runtimes

Most tools take the proxy from an option or from the `HTTP_PROXY` and `HTTPS_PROXY` environment variables:

```bash nocheck
curl -x http://localhost:1080 http://localhost:8081/inventory/42
export HTTP_PROXY=http://localhost:1080 HTTPS_PROXY=http://localhost:1080
```

(The example check has no service on port 8081, so it does not run this block.) Check how your runtime treats local
addresses: Go's `net/http` never proxies a request for `localhost` or a loopback address, and `NO_PROXY` turns the
proxy off for the hosts it lists.

### The whole JVM

Set the JDK's proxy properties when you start the JVM:

```text
-Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080
-Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080
-Dhttp.nonProxyHosts=
```

`HttpURLConnection`, the `java.net.http.HttpClient` and every library that asks the default `ProxySelector` then use
the server. The JDK skips the proxy for `localhost` and `127.*` by default; the empty `http.nonProxyHosts` turns that
off, which you need while the service runs on your machine. Clients with their own connection code (Apache HttpClient,
Jetty, Reactor Netty) ignore these properties unless told otherwise, and are configured as below.

### Java's built-in clients

`java.net.http.HttpClient`, from Java 11:

```java
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.http.HttpClient;

HttpClient client = HttpClient.newBuilder()
    .proxy(ProxySelector.of(new InetSocketAddress("localhost", 1080)))
    .build();
```

`HttpURLConnection`:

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

The builder takes the proxy as a host, in versions 4 and 5:

```java
import org.apache.http.HttpHost;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;

CloseableHttpClient client = HttpClients.custom()
    .setProxy(new HttpHost("localhost", 1080))
    .build();
```

In version 5 the classes are in `org.apache.hc.core5.http.HttpHost` and `org.apache.hc.client5.http.impl.classic`.

### Spring RestTemplate

The default request factory takes a `java.net.Proxy`:

```java
import java.net.InetSocketAddress;
import java.net.Proxy;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
factory.setProxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080)));
RestTemplate restTemplate = new RestTemplate(factory);
```

A `RestTemplate` built on Apache HttpClient takes the client above through `HttpComponentsClientHttpRequestFactory`.

### Spring WebClient

`WebClient` on Reactor Netty sets the proxy on the Netty client:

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

For HTTPS, add `.secure(ssl -> ssl.sslContext(sslContext))` to the Netty client, with an `SslContext` from Netty's
`SslContextBuilder.forClient().trustManager(new File("mock-server-ca.pem")).build()`.

### Google HTTP Client

`NetHttpTransport` takes a `java.net.Proxy`:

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

Jetty 9 adds the proxy with `getProxyConfiguration().getProxies().add(...)`.

### Jersey client

Jersey's proxy setting needs a connector that supports it, such as the Apache connector:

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

On Jakarta EE, `ClientBuilder` and `Client` are in `jakarta.ws.rs.client`.

### AsyncHttpClient

```java
import static org.asynchttpclient.Dsl.asyncHttpClient;
import static org.asynchttpclient.Dsl.config;
import static org.asynchttpclient.Dsl.proxyServer;

import org.asynchttpclient.AsyncHttpClient;

AsyncHttpClient client = asyncHttpClient(config().setProxyServer(proxyServer("localhost", 1080)));
```

### A Mac and its browsers

macOS sends the traffic of Safari, Chrome and every app that uses the system's settings through a proxy set in
**System Settings → Network**: choose the network service (Wi-Fi, say), then **Details… → Proxies**, and turn on

- **Web proxy (HTTP)**, server `localhost`, port `1080`;
- **Secure web proxy (HTTPS)**, the same server and port.

On macOS 12 and earlier the same settings are in **System Preferences → Network → Advanced… → Proxies**. Firefox has
its own, under **Settings → Network Settings**, and can use the system's. For HTTPS, add the server's CA to the
keychain (or to Firefox's certificate store) and trust it.

## SOCKS proxy

A SOCKS proxy carries any TCP connection, so it can take every socket of a JVM or of a machine. The server reads SOCKS4
and SOCKS5 on its one port; inside the tunnel it reads HTTP, and HTTPS as for the web proxy.

```bash nocheck
curl --socks5-hostname localhost:1080 http://localhost:8081/inventory/42
```

### The whole JVM, over SOCKS

```text
-DsocksProxyHost=localhost -DsocksProxyPort=1080
```

Every socket the JVM opens without a proxy of its own then goes through the server.

### Java clients over SOCKS

A `java.net.Proxy` of type `SOCKS` works wherever a client takes one, such as `HttpURLConnection` and the Google HTTP
Client's `NetHttpTransport`:

```java
Proxy proxy = new Proxy(Proxy.Type.SOCKS, new InetSocketAddress("localhost", 1080));
HttpURLConnection connection =
    (HttpURLConnection) new URL("http://localhost:8081/inventory/42").openConnection(proxy);
```

Apache HttpClient has no SOCKS setting: register a `ConnectionSocketFactory` whose `createSocket` returns
`new Socket(proxy)` for that `proxy`, or use the JVM-wide properties above.

### A Mac, over SOCKS

In **System Settings → Network → (the service) → Details… → Proxies**, turn on **SOCKS proxy**, server `localhost`,
port `1080`. Every app that follows the system's settings then connects through the server.

## Trust the server's CA

To read HTTPS, the server answers each tunnelled TLS connection with a certificate for the requested host, signed by
its certificate authority. Fetch the CA certificate from the server:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Then trust it where the client looks:

| Client | How it trusts `mock-server-ca.pem` |
| --- | --- |
| `curl` | `--cacert mock-server-ca.pem` |
| Python (`requests`) | `REQUESTS_CA_BUNDLE=mock-server-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=mock-server-ca.pem` |
| OpenSSL-based tools | `SSL_CERT_FILE=mock-server-ca.pem` |
| a JVM | a trust store holding it, below |
| macOS and its browsers | Keychain Access: import it and set it to *Always Trust* |

For a JVM, import it into a trust store and point the JVM at that store:

```sh
keytool -importcert -noprompt -alias mock-server -file mock-server-ca.pem \
  -keystore mock-server-truststore.p12 -storepass changeit
java -Djavax.net.ssl.trustStore=mock-server-truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit ...
```

The built-in CA is the same in every copy of the server, and its private key is public: trust it only on a machine
used for tests. `mock-server run --proxy-setup` makes a CA of the server's own and prints the variables above ready to
paste; [TLS](tls.md) covers every certificate setting.

## Check that it works

Send a request the way the code under test does, then ask the server what it saw:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/.*" }'
```

An empty list (`[]`) means the request did not come through the server: the client skipped the proxy (a
`localhost` exception, `NO_PROXY`), or it calls another address. [Debugging proxied
traffic](debugging-proxied-traffic.md) goes on from here.
