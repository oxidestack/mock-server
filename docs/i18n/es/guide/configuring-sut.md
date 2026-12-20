# Configurar el sistema bajo prueba

<!-- languages:begin -->
[English](../../../guide/configuring-sut.md) · [Русский](../../ru/guide/configuring-sut.md) · [中文](../../zh/guide/configuring-sut.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/configuring-sut.md: 28ad08e115e2 -->

Para grabar o verificar lo que envía tu código, sus peticiones deben llegar a mock-server. Esta página muestra cómo
enviarlas allí: apuntando el código al servidor como si fuera el servicio, o configurando el servidor como proxy de un
cliente HTTP, de una JVM o de una máquina entera. Continúa el servicio de pedidos de [Primeros pasos con el proxy](proxy.md),
cuyas peticiones al servicio de inventario en `localhost:8081` deben pasar por el servidor en `localhost:1080`.

## Elige cómo llega el tráfico

```mermaid
flowchart TD
    accTitle: Elegir cómo llega el código bajo prueba a mock-server
    Q1{¿Puedes cambiar la dirección a la que llama el código?} -->|sí| PF[Reenvío de puerto: llamar al servidor en lugar del servicio]
    Q1 -->|no| Q2{¿El cliente o su entorno de ejecución admite un ajuste de proxy?}
    Q2 -->|un proxy HTTP| WP[Proxy web, HTTP y HTTPS]
    Q2 -->|solo SOCKS| SP[Proxy SOCKS]
    Q2 -->|ninguno| HOSTS[Reenvío de puerto con una entrada en /etc/hosts]
```

Los tres se sirven a la vez en el único puerto del servidor:

| | Reenvío de puerto | Proxy web | Proxy SOCKS |
| --- | --- | --- | --- |
| Qué cambia el cliente | la dirección a la que llama | su ajuste de proxy HTTP | su ajuste SOCKS |
| Servicios por servidor | uno | cualquiera | cualquiera |
| HTTPS | el cliente llama al servidor por TLS | con túnel mediante `CONNECT` | con túnel mediante SOCKS |
| Uso típico | la URL de un servicio en la configuración | un cliente HTTP, una JVM, un navegador | una JVM o una máquina, cada socket |

Elijas el que elijas, las expectativas siguen yendo primero: una petición que coincide con una la responde esa expectativa, y
solo el resto llega al servicio real.

## Reenvío de puerto

El servidor reenvía a un único servicio fijo toda petición con la que no coincide ninguna expectativa. Inícialo con la
dirección de ese servicio:

```sh
mock-server proxy -p 1080 --to localhost:8081
```

`--to` establece las propiedades `proxyRemoteHost` y `proxyRemotePort`, que también aceptan la imagen y las demás formas de
iniciar el servidor ([Configuración](configuration.md)):

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_REMOTE_HOST=host.docker.internal -e MOCKSERVER_PROXY_REMOTE_PORT=8081 \
  quay.io/oxidestack/mock-server:9.3.0
```

Después haz que el código llame a `http://localhost:1080` donde llamaba a `http://localhost:8081`: cambia la URL base en su
configuración o, cuando la dirección es fija, añade una línea a `/etc/hosts` que envíe el nombre del servicio a la máquina
donde corre el servidor, y ejecuta el servidor en el puerto al que llama el código. El plano de control sigue bajo
`/mockserver/`, así que las pruebas crean expectativas y verifican en la misma dirección.

Un servidor reenvía a un servicio. Para varios, ejecuta un servidor por servicio, o usa los [mapeos
proxyPass](configuration.md), que reenvían según el prefijo de la ruta.

## Proxy web

Un cliente con un ajuste de proxy HTTP envía cada petición al servidor con la URL completa del servicio, y el servidor la
reenvía allí. Para HTTPS, el cliente abre un túnel con `CONNECT`, y el servidor lee el tráfico de su interior con un
certificado que firma él mismo; el cliente debe confiar en la autoridad certificadora (CA) del servidor, como muestra
[Confiar en la CA del servidor](#confiar-en-la-ca-del-servidor).
Un `CONNECT` enviado dentro de un flujo HTTP/2 se atiende igual: el servidor responde `200` y el flujo transporta el túnel, con la misma autenticación de proxy que un `CONNECT` de HTTP/1.1.

### Herramientas de línea de comandos y entornos de ejecución

La mayoría de las herramientas toman el proxy de una opción o de las variables de entorno `HTTP_PROXY` y `HTTPS_PROXY`:

```bash nocheck
curl -x http://localhost:1080 http://localhost:8081/inventory/42
export HTTP_PROXY=http://localhost:1080 HTTPS_PROXY=http://localhost:1080
```

(La comprobación de los ejemplos no tiene ningún servicio en el puerto 8081, así que no ejecuta este bloque.) Comprueba cómo
trata tu entorno de ejecución las direcciones locales: el `net/http` de Go nunca usa proxy para una petición a `localhost` o a
una dirección de loopback, y `NO_PROXY` desactiva el proxy para los hosts que enumera.

### Toda la JVM

Establece las propiedades de proxy del JDK al iniciar la JVM:

```text
-Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080
-Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080
-Dhttp.nonProxyHosts=
```

`HttpURLConnection`, el `java.net.http.HttpClient` y toda biblioteca que consulte el `ProxySelector` por defecto usan
entonces el servidor. El JDK omite el proxy para `localhost` y `127.*` por defecto; el `http.nonProxyHosts` vacío lo
desactiva, lo cual necesitas mientras el servicio corre en tu máquina. Los clientes con su propio código de conexión (Apache
HttpClient, Jetty, Reactor Netty) ignoran estas propiedades salvo que se les indique lo contrario, y se configuran como se
explica a continuación.

### Clientes integrados de Java

`java.net.http.HttpClient`, desde Java 11:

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

El builder recibe el proxy como host, en las versiones 4 y 5:

```java
import org.apache.http.HttpHost;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;

CloseableHttpClient client = HttpClients.custom()
    .setProxy(new HttpHost("localhost", 1080))
    .build();
```

En la versión 5 las clases están en `org.apache.hc.core5.http.HttpHost` y `org.apache.hc.client5.http.impl.classic`.

### Spring RestTemplate

La factoría de peticiones por defecto recibe un `java.net.Proxy`:

```java
import java.net.InetSocketAddress;
import java.net.Proxy;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
factory.setProxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080)));
RestTemplate restTemplate = new RestTemplate(factory);
```

Un `RestTemplate` construido sobre Apache HttpClient recibe el cliente anterior mediante
`HttpComponentsClientHttpRequestFactory`.

### Spring WebClient

`WebClient` sobre Reactor Netty establece el proxy en el cliente de Netty:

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

Para HTTPS, añade `.secure(ssl -> ssl.sslContext(sslContext))` al cliente de Netty, con un `SslContext` obtenido de
`SslContextBuilder.forClient().trustManager(new File("mock-server-ca.pem")).build()` de Netty.

### Google HTTP Client

`NetHttpTransport` recibe un `java.net.Proxy`:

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

Jetty 9 añade el proxy con `getProxyConfiguration().getProxies().add(...)`.

### Cliente Jersey

El ajuste de proxy de Jersey necesita un conector que lo admita, como el conector de Apache:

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

En Jakarta EE, `ClientBuilder` y `Client` están en `jakarta.ws.rs.client`.

### AsyncHttpClient

```java
import static org.asynchttpclient.Dsl.asyncHttpClient;
import static org.asynchttpclient.Dsl.config;
import static org.asynchttpclient.Dsl.proxyServer;

import org.asynchttpclient.AsyncHttpClient;

AsyncHttpClient client = asyncHttpClient(config().setProxyServer(proxyServer("localhost", 1080)));
```

### Un Mac y sus navegadores

macOS envía el tráfico de Safari, Chrome y de toda aplicación que use los ajustes del sistema a través de un proxy
configurado en **System Settings → Network**: elige el servicio de red (Wi-Fi, por ejemplo), luego **Details… → Proxies**, y
activa

- **Web proxy (HTTP)**, servidor `localhost`, puerto `1080`;
- **Secure web proxy (HTTPS)**, el mismo servidor y puerto.

En macOS 12 y anteriores los mismos ajustes están en **System Preferences → Network → Advanced… → Proxies**. Firefox tiene
los suyos, en **Settings → Network Settings**, y puede usar los del sistema. Para HTTPS, añade la CA del servidor al llavero
(o al almacén de certificados de Firefox) y confía en ella.

## Proxy SOCKS

Un proxy SOCKS transporta cualquier conexión TCP, así que puede recoger todos los sockets de una JVM o de una máquina. El
servidor entiende SOCKS4 y SOCKS5 en su único puerto; dentro del túnel lee HTTP, y HTTPS como en el proxy web.

```bash nocheck
curl --socks5-hostname localhost:1080 http://localhost:8081/inventory/42
```

### Toda la JVM, por SOCKS

```text
-DsocksProxyHost=localhost -DsocksProxyPort=1080
```

Todo socket que la JVM abre sin un proxy propio pasa entonces por el servidor.

### Clientes Java por SOCKS

Un `java.net.Proxy` de tipo `SOCKS` funciona allí donde un cliente lo admite, como `HttpURLConnection` y el
`NetHttpTransport` de Google HTTP Client:

```java
Proxy proxy = new Proxy(Proxy.Type.SOCKS, new InetSocketAddress("localhost", 1080));
HttpURLConnection connection =
    (HttpURLConnection) new URL("http://localhost:8081/inventory/42").openConnection(proxy);
```

Apache HttpClient no tiene ajuste SOCKS: registra una `ConnectionSocketFactory` cuyo `createSocket` devuelva
`new Socket(proxy)` para ese `proxy`, o usa las propiedades de toda la JVM anteriores.

### Un Mac, por SOCKS

En **System Settings → Network → (el servicio) → Details… → Proxies**, activa **SOCKS proxy**, servidor `localhost`, puerto
`1080`. Toda aplicación que siga los ajustes del sistema se conecta entonces a través del servidor.

## Confiar en la CA del servidor

Para leer HTTPS, el servidor responde a cada conexión TLS con túnel con un certificado para el host solicitado, firmado por su
autoridad certificadora. Obtén el certificado de la CA del servidor:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Después confía en él donde lo busque el cliente:

| Cliente | Cómo confía en `mock-server-ca.pem` |
| --- | --- |
| `curl` | `--cacert mock-server-ca.pem` |
| Python (`requests`) | `REQUESTS_CA_BUNDLE=mock-server-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=mock-server-ca.pem` |
| herramientas basadas en OpenSSL | `SSL_CERT_FILE=mock-server-ca.pem` |
| una JVM | un almacén de confianza que lo contenga, abajo |
| macOS y sus navegadores | Keychain Access: impórtalo y márcalo como *Always Trust* |

Para una JVM, impórtalo en un almacén de confianza y apunta la JVM a ese almacén:

```sh
keytool -importcert -noprompt -alias mock-server -file mock-server-ca.pem \
  -keystore mock-server-truststore.p12 -storepass changeit
java -Djavax.net.ssl.trustStore=mock-server-truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit ...
```

La CA incorporada es la misma en todas las copias del servidor, y su clave privada es pública: confía en ella solo en una
máquina usada para pruebas. `mock-server run --proxy-setup` crea una CA propia del servidor e imprime las variables anteriores
listas para pegar; [TLS](tls.md) cubre todos los ajustes de certificados.

## Comprueba que funciona

Envía una petición como lo hace el código bajo prueba y pregunta después al servidor qué vio:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/.*" }'
```

Una lista vacía (`[]`) significa que la petición no pasó por el servidor: el cliente se saltó el proxy (una excepción para
`localhost`, `NO_PROXY`) o llama a otra dirección. [Depurar el tráfico con proxy](debugging-proxied-traffic.md) continúa desde
aquí.
