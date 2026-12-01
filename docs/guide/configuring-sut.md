# Configuring the system under test

How to send a system under test's traffic through mock-server: as a port-forwarding proxy, a web proxy (HTTP and
HTTPS) or a SOCKS proxy, and how to configure common Java HTTP clients, the JVM and macOS for each.

mock-server provides the following types of proxy:

- [**Port Forwarding**](#port-forwarding)
  - all requests for a specific local port are forwarded to a different (local or remote) port and hostname for the
    system being proxied
- [**Web Proxy**](#web-proxy-and-secure-web-proxy) (i.e. HTTP proxy)
  - each request is forwarded dynamically using its Host header
- [**Secure Web Proxy**](#web-proxy-and-secure-web-proxy) (i.e. HTTPS tunneling proxying)
  - requests are forwarded using a CONNECT request that sets up an HTTP tunnel
  - an SSL certificate is auto-generated allowing encrypted HTTPS traffic to be recorded transparently
- [**SOCKS Proxy**](#socks-proxy) (i.e. dynamic port forwarding)
  - requests are forwarded using a SOCK CONNECT CMD request that establishes a socket tunnel
  - if the traffic is encrypted an SSL certificate is auto-generated allowing SSL traffic to be recorded transparently

## Proxy types

| Proxy type | Code changes in client? | Proxies multiple hosts? |
|----|----|----|
| [Port Forwarding](#port-forwarding) | No — change the destination host/port or add an `/etc/hosts` entry | No — one remote host per instance |
| [Web Proxy (HTTP)](#web-proxy-and-secure-web-proxy) | Yes — configure the HTTP proxy in your HTTP client or OS | Yes |
| [Secure Web Proxy (HTTPS)](#web-proxy-and-secure-web-proxy) | Yes — configure the HTTPS proxy in your HTTP client | Yes |
| [SOCKS Proxy](#socks-proxy) | No — configure at the OS or JVM level | Yes |

The port forwarding and the SOCKS proxy are the most transparent and typically don't require any code changes. However
the Web Proxy and Secure Web Proxy ensure only configured clients are proxied and that multiple services can be
simultaneously proxied.

## Port forwarding

### Client

Port forwarding is very simple as it does not require any code changes. The port forwarding proxy is configured to send
all received requests to remote port and host.

Although the port forwarding proxy is the simplest proxy, it can only proxy a single remote port and host. To forward
multiple ports, multiple port forwarding proxies, should be run as separate processes.

There are two main approaches for routing requests via the port forwarding proxy.

1.  Update the remote service host and port used by the client, typically this is either hard coded or in a
    configuration file. Change the remote service host and port to the host and port where the proxy is running.
2.  Add entry to the **/etc/hosts** file to map one or more remote domain names to the machine where the proxy is
    running. This approach will not require any configuration file changes as the operating system will resolve the
    remote domain name to matching where the proxy is running. However, this approach will only work if it is possible
    to start mock-server locally on the same port the client is connecting to on the remote machine.

### Proxy

To run the Port Forwarding Proxy the following values need to be provided to mock-server:

- **serverPort** - specifies the HTTP and HTTPS port for mock-server.
- **proxyRemotePort** - specifies the port to forward all proxy requests to.
- **proxyRemoteHost** - specifies the host to forward all proxy requests to as a domain name or ip address. The default
  is an empty value (`""`), so a host **must** be provided alongside **proxyRemotePort** — without an explicit host
  nothing is forwarded.

[Running the server](running.md) says how to start mock-server with these values; each is also a [configuration
property](configuration.md).

## Web proxy and secure web proxy

### Client

To use the Web Proxy and Secure Web Proxy HTTP clients must be configured correctly.

The Java examples below read the `http.proxyHost` and `http.proxyPort` system properties to locate mock-server. Set them
when launching the JVM (or via `System.setProperty(...)` before the client is created), for example pointing at a
mock-server running locally on port **1080**:

```text
-Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080
```

Example code or screen-shots is shown below explaining how to configure the following clients:

- [Java JDK HttpURLConnection](#java-jdk-httpurlconnection-http)
- [Apache HttpClient](#apache-httpclient-http)
- [Spring RestTemplate](#spring-resttemplate)
- [Spring WebClient](#spring-webclient)
- [Google HTTP Client](#google-http-client-http)
- [Jetty HttpClient](#jetty-httpclient)
- [Jersey Client](#jersey-client)
- [Grizzly AsyncHttpClient](#grizzly-asynchttpclient)
- [Apple Mac HTTP & HTTPS (i.e. Chrome, Safari, Firefox, etc)](#apple-mac-http-and-https-chrome-safari-firefox)

### Proxy

To run the Web Proxy or Secure Web Proxy the following values need to be provided to mock-server:

- **serverPort** - specifies the HTTP and HTTPS port for mock-server.

[Running the server](running.md) says how to start mock-server with these values; each is also a [configuration
property](configuration.md).

### Java JDK HttpURLConnection (HTTP)

Configure the Web or Secure Web Proxy with an
[HttpURLConnection](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/net/HttpURLConnection.html) from
the Java JDK, as follows:

```java
private HttpURLConnection sendRequestViaProxy(URL url) throws IOException {
    Proxy proxy = new Proxy(Proxy.Type.HTTP, new InetSocketAddress(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort"))));
    return (HttpURLConnection) url.openConnection(proxy);
}
```

### Apache HttpClient (HTTP)

Configure the Web or Secure Web Proxy with an [Apache HttpClient](https://hc.apache.org/httpcomponents-client-ga/), as
follows:

```java
HttpHost httpHost = new HttpHost(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort")));
DefaultProxyRoutePlanner defaultProxyRoutePlanner = new DefaultProxyRoutePlanner(httpHost);
HttpClient httpClient = HttpClients.custom().setRoutePlanner(defaultProxyRoutePlanner).build();
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the Web Proxy (i.e. HTTP Proxy) with a Apache HttpClient called
[BookServiceApacheHttpClient](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/apacheclient/BookServiceApacheHttpClient.java)
that demonstrates a fully working example.

### Spring RestTemplate

Configure the Web or Secure Web Proxy with a [Spring
RestTemplate](https://docs.spring.io/spring/docs/current/javadoc-api/org/springframework/web/client/RestTemplate.html),
as follows:

```java
RestTemplate restTemplate = new RestTemplate();
HttpHost httpHost = new HttpHost(
        System.getProperty("http.proxyHost"),
        Integer.parseInt(System.getProperty("http.proxyPort"))
);
DefaultProxyRoutePlanner defaultProxyRoutePlanner = new DefaultProxyRoutePlanner(httpHost);
HttpClient httpClient = HttpClients.custom().setRoutePlanner(defaultProxyRoutePlanner).build();
restTemplate.setRequestFactory(new HttpComponentsClientHttpRequestFactory(httpClient));
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the Web Proxy (i.e. HTTP Proxy) with a Spring RestTemplate called
[BookServiceSpringRestTemplate](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/springresttemplate/BookServiceSpringRestTemplate.java)
that demonstrates a fully working example.

### Spring WebClient

Configure the Web or Secure Web Proxy with a [Spring
WebClient](https://docs.spring.io/spring-framework/docs/current/reference/html/web-reactive.html#webflux-client), as
follows:

```java
SslContext sslContext = new NettySslContextFactory(Configuration.configuration(), new MockServerLogger(getClass()), false).createClientSslContext(false, false);
return WebClient.builder()
    .clientConnector(
        new ReactorClientHttpConnector(
            HttpClient
                .create()
                .secure(SslProvider.builder().sslContext(sslContext).build())
                .proxy(proxy -> proxy
                    .type(ProxyProvider.Proxy.HTTP)
                    .host(System.getProperty("http.proxyHost"))
                    .port(Integer.parseInt(System.getProperty("http.proxyPort")))
                )
        )
    )
    .baseUrl(baseUrl)
    .build();
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the Web Proxy (i.e. HTTP Proxy) with a Spring WebClient called
[BookServiceSpringWebClient](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/springwebclient/https/BookServiceSpringWebClient.java)
that demonstrates a fully working example.

### Google HTTP Client (HTTP)

Configure the Web or Secure Web Proxy with a [Google HTTP Client](https://github.com/google/google-http-java-client), as
follows:

```java
private HttpResponse sendRequestViaProxy(URL url, String method, @Nullable HttpContent content) throws IOException {
    ProxySelector defaultProxySelector = ProxySelector.getDefault();
    try {
        ProxySelector.setDefault(new ProxySelector() {
            @Override
            public List<Proxy> select(URI uri) {
                return Arrays.asList(new Proxy(Proxy.Type.HTTP, new InetSocketAddress(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort")))));
            }

            @Override
            public void connectFailed(URI uri, SocketAddress sa, IOException ioe) {
                System.out.println("Connection could not be established to proxy at socket [" + sa + "]");
                ioe.printStackTrace();
            }
        });
        HttpRequestFactory requestFactory = new NetHttpTransport().createRequestFactory();
        return requestFactory.buildRequest(method, new GenericUrl(url), content).execute();
    } finally {
        ProxySelector.setDefault(defaultProxySelector);
    }
}
```

### Jetty HttpClient

Configure the Web or Secure Web Proxy with a [Jetty
HttpClient](https://www.eclipse.org/jetty/documentation/current/http-client.html), as follows:

**Jetty HttpClient 9.x**

```java
HttpClient httpClient = new HttpClient();
try {
    httpClient.getProxyConfiguration().getProxies().add(new HttpProxy(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort"))));
    httpClient.start();
} catch (Exception e) {
    throw new RuntimeException("Exception creating HttpClient", e);
}
```

**Jetty HttpClient 8.x**

```java
HttpClient httpClient = new HttpClient();
try {
    httpClient.setProxy(new Address(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort"))));
    httpClient.start();
} catch (Exception e) {
    throw new RuntimeException("Exception creating HttpClient", e);
}
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the Web Proxy (i.e. HTTP Proxy) with a Jetty HttpClient called
[BookServiceJettyHttpClient](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/jettyclient/BookServiceJettyHttpClient.java)
that demonstrates a fully working example.

### Jersey Client

Configure the Web or Secure Web Proxy with a [Jersey Client](https://jersey.java.net/documentation/latest/client.html),
as follows:

```java
ClientConfig clientConfig = new ClientConfig().register(new JacksonFeature())
                                              .connectorProvider(new ApacheConnectorProvider());
clientConfig.property(ClientProperties.PROXY_URI, "http://" + System.getProperty("http.proxyHost") + ":" + System.getProperty("http.proxyPort"));
Client client = ClientBuilder.newClient(clientConfig);
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the Web Proxy (i.e. HTTP Proxy) with a Jersey Client called
[BookServiceJerseyClient](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/jerseyclient/BookServiceJerseyClient.java)
that demonstrates a fully working example.

### Grizzly AsyncHttpClient

Configure the Web or Secure Web Proxy with a [Grizzly
AsyncHttpClient](https://github.com/AsyncHttpClient/async-http-client), as follows:

```java
AsyncHttpClientConfig.Builder clientConfigBuilder = new AsyncHttpClientConfig.Builder();
clientConfigBuilder.setProxyServerSelector(ProxyUtils.createProxyServerSelector(HttpProxy.proxySelector()));
AsyncHttpClient asyncHttpClient = new AsyncHttpClient(clientConfigBuilder.build());
```

The [mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java) project contains
an example of using the Web Proxy (i.e. HTTP Proxy) with a Grizzly AsyncHttpClient called
[BookServiceGrizzlyHttpClient](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java) that
demonstrates a fully working example.

### Apple Mac HTTP and HTTPS (Chrome, Safari, Firefox)

The Apple Mac can be configure to send all HTTP or HTTPS request via a proxy. This is done in the proxy settings in
System Preferences \> Network \> Advanced \> Proxies, as follows:

**1. System Preferences**

![Apple Mac System Preferences](../../site/src/assets/upstream/mac_proxy_configuration/system_preferences.png)

**2. Network Preferences**

![Apple Mac Network Preferences](../../site/src/assets/upstream/mac_proxy_configuration/system_preferences_network.png)

**3. Web Proxy Settings (HTTP requests)**

![Web Proxy Configuration](../../site/src/assets/upstream/mac_proxy_configuration/network_web_proxy.png)

**4. Secure Web Proxy Settings (HTTPS requests)**

![Secure Web Proxy Configuration](../../site/src/assets/upstream/mac_proxy_configuration/network_secure_web_proxy.png)

## SOCKS proxy

### Client

The SOCKS Proxy operates at the socket level, therefore, it is possible to configure a single client, an entire JVM or
an entire operating system to send all network requests via the SOCKS Proxy.

Example code or screen-shots is shown below explaining how to configure the following clients:

- [Apache HttpClient](#apache-httpclient-socks)
- [Java JDK HttpURLConnection](#java-jdk-httpurlconnection-socks)
- [Google HTTP Client](#google-http-client-socks)
- [Java Virtual Machine Network Stack](#jvm-configuration)
- [Apple Mac Network Stack (i.e. SOCKS)](#apple-mac-network-stack-socks)

### Proxy

To run the SOCKS Proxy the following values need to be provided to mock-server:

- **serverPort** - specifies the SOCKS port for mock-server.

[Running the server](running.md) says how to start mock-server with these values; each is also a [configuration
property](configuration.md).

### Apache HttpClient (SOCKS)

Configure the SOCKS Proxy with an [Apache HttpClient](https://hc.apache.org/httpcomponents-client-ga/), as follows:

```java
Registry<ConnectionSocketFactory> socketFactoryRegistry = RegistryBuilder.<ConnectionSocketFactory>create()
        .register("http", new ConnectionSocketFactory() {

            public Socket createSocket(final HttpContext context) throws IOException {
                return new Socket(
                        java.net.Proxy.Type.SOCKS,
                        new InetSocketAddress(
                                System.getProperty("http.proxyHost"),
                                Integer.parseInt(System.getProperty("http.proxyPort"))
                        )));
            }

            public Socket connectSocket(
                    final int connectTimeout,
                    final Socket socket,
                    final HttpHost host,
                    final InetSocketAddress remoteAddress,
                    final InetSocketAddress localAddress,
                    final HttpContext context) throws IOException {
                Socket sock;
                if (socket != null) {
                    sock = socket;
                } else {
                    sock = createSocket(context);
                }
                if (localAddress != null) {
                    sock.bind(localAddress);
                }
                try {
                    sock.connect(remoteAddress, connectTimeout);
                } catch (SocketTimeoutException ex) {
                    throw new ConnectTimeoutException(ex, host, remoteAddress.getAddress());
                }
                return sock;
            }

        })
        .build();

PoolingHttpClientConnectionManager clientConnectionManager = new PoolingHttpClientConnectionManager(socketFactoryRegistry);
HttpClient httpClient = HttpClients.custom()
        .setConnectionManager(clientConnectionManager)
        .build();
```

### Java JDK HttpURLConnection (SOCKS)

Configure the SOCKS Proxy with an
[HttpURLConnection](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/net/HttpURLConnection.html) from
the Java JDK, as follows:

```java
private HttpURLConnection sendRequestViaProxy(URL url) throws IOException {
    Proxy proxy = new Proxy(Proxy.Type.SOCKS, new InetSocketAddress(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort"))));
    return (HttpURLConnection) url.openConnection(proxy);
}
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the SOCKS Proxy with a HttpURLConnection called
[BookServiceJavaHttpClient](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/javaclient)
that demonstrates a fully working example.

### Google HTTP Client (SOCKS)

Configure the SOCKS Proxy with a [Google HTTP Client](https://github.com/google/google-http-java-client), as follows:

```java
private HttpResponse sendRequestViaProxy(URL url, String method, @Nullable HttpContent content) throws IOException {
    ProxySelector defaultProxySelector = ProxySelector.getDefault();
    try {
        ProxySelector.setDefault(new ProxySelector() {
            @Override
            public List<Proxy> select(URI uri) {
                return Arrays.asList(new Proxy(Proxy.Type.SOCKS, new InetSocketAddress(System.getProperty("http.proxyHost"), Integer.parseInt(System.getProperty("http.proxyPort")))));
            }

            @Override
            public void connectFailed(URI uri, SocketAddress sa, IOException ioe) {
                System.out.println("Connection could not be established to proxy at socket [" + sa + "]");
                ioe.printStackTrace();
            }
        });
        HttpRequestFactory requestFactory = new NetHttpTransport().createRequestFactory();
        return requestFactory.buildRequest(method, new GenericUrl(url), content).execute();
    } finally {
        ProxySelector.setDefault(defaultProxySelector);
    }
}
```

The
[mockserver-example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/proxy/web/controller)
project contains an example of using the SOCKS Proxy with a Google HTTP Client called
[BookServiceGoogleHttpClient](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/java/src/main/java/org/mockserver/examples/proxy/service/googleclient/http/BookServiceGoogleHttpClient.java)
that demonstrates a fully working example.

### JVM configuration

It is possible to enable the SOCK proxy for the entire JVM, as follows:

```java
ProxySelector.setDefault(new ProxySelector() {
    @Override
    public List<java.net.Proxy> select(URI uri) {
        return Arrays.asList(
                new java.net.Proxy(
                            java.net.Proxy.Type.SOCKS,
                        new InetSocketAddress(
                                System.getProperty("http.proxyHost"),
                                Integer.parseInt(System.getProperty("http.proxyPort"))
                        )
                )
        );
    }

    @Override
    public void connectFailed(URI uri, SocketAddress sa, IOException ioe) {
        logger.error("Connection could not be established to proxy at socket [" + sa + "]", ioe);
    }
});
```

### Apple Mac network stack (SOCKS)

The Apple Mac can be configure to send all network requests via a SOCKS proxy. This is done in the proxy settings in
System Preferences \> Network \> Advanced \> Proxies, as follows:

**1. System Preferences**

![Apple Mac System Preferences](../../site/src/assets/upstream/mac_proxy_configuration/system_preferences.png)

**2. Network Preferences**

![Apple Mac Network Preferences](../../site/src/assets/upstream/mac_proxy_configuration/system_preferences_network.png)

**3. SOCKS Proxy Settings**

![SOCKS Proxy Configuration](../../site/src/assets/upstream/mac_proxy_configuration/network_socks_proxy.png)

---

*Derived from MockServer's documentation, [Configuring the System Under Test](https://www.mock-server.com/proxy/configuring_sut.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
