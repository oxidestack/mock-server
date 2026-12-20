# Настройка тестируемой системы

<!-- languages:begin -->
[English](../../../guide/configuring-sut.md) · **Русский** · [中文](../../zh/guide/configuring-sut.md) · [Español](../../es/guide/configuring-sut.md)
<!-- languages:end -->
<!-- translation of docs/guide/configuring-sut.md: 28ad08e115e2 -->

Чтобы записывать или проверять то, что отправляет ваш код, его запросы должны доходить до mock-server. Эта страница
показывает, как их туда направить: указать коду сервер так, будто это сервис, или задать сервер как прокси для
HTTP-клиента, JVM или всей машины. Она продолжает сервис заказов из [первых шагов с проксированием](proxy.md), чьи запросы
к сервису склада на `localhost:8081` должны проходить через сервер на `localhost:1080`.

## Выберите, как трафик попадёт на сервер

```mermaid
flowchart TD
    accTitle: Выбор способа, которым тестируемый код попадает на mock-server
    Q1{Можно ли изменить адрес, по которому обращается код?} -->|да| PF[Перенаправление порта: обращаться к серверу вместо сервиса]
    Q1 -->|нет| Q2{Есть ли у клиента или его среды выполнения настройка прокси?}
    Q2 -->|HTTP-прокси| WP[Веб-прокси, HTTP и HTTPS]
    Q2 -->|только SOCKS| SP[Прокси SOCKS]
    Q2 -->|ни той ни другой| HOSTS[Перенаправление порта с записью в /etc/hosts]
```

Все три способа обслуживаются одним портом сервера, одновременно:

| | Перенаправление порта | Веб-прокси | Прокси SOCKS |
| --- | --- | --- | --- |
| Что меняет клиент | адрес, по которому обращается | настройку HTTP-прокси | настройку SOCKS |
| Сервисов на сервер | один | любое число | любое число |
| HTTPS | клиент обращается к серверу по TLS | туннель через `CONNECT` | туннель через SOCKS |
| Типичное применение | URL сервиса в конфигурации | HTTP-клиент, JVM, браузер | JVM или машина, каждый сокет |

Какой бы способ вы ни выбрали, ожидания по-прежнему первые: запрос, которому соответствует ожидание, получает ответ от него,
и только остальные доходят до настоящего сервиса.

## Перенаправление порта

Сервер перенаправляет каждый запрос, которому не соответствует ни одно ожидание, на один заданный сервис. Запустите его с
адресом этого сервиса:

```sh
mock-server proxy -p 1080 --to localhost:8081
```

`--to` задаёт свойства `proxyRemoteHost` и `proxyRemotePort`, которые принимают и образ, и остальные способы запуска
сервера ([Конфигурация](configuration.md)):

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_REMOTE_HOST=host.docker.internal -e MOCKSERVER_PROXY_REMOTE_PORT=8081 \
  quay.io/oxidestack/mock-server:9.3.0
```

Затем сделайте так, чтобы код обращался к `http://localhost:1080` там, где обращался к `http://localhost:8081`: измените
базовый URL в его конфигурации или, когда адрес жёстко задан, добавьте в `/etc/hosts` строку, которая направляет имя
сервиса на машину, где работает сервер, и запустите сервер на порту, к которому обращается код. Control plane остаётся под
`/mockserver/`, так что тесты задают ожидания и проверяют на том же адресе.

Один сервер перенаправляет на один сервис. Для нескольких запустите по серверу на сервис или используйте [сопоставления
proxyPass](configuration.md), которые перенаправляют по префиксу пути.

## Веб-прокси

Клиент с настройкой HTTP-прокси отправляет каждый запрос на сервер с полным URL сервиса, а сервер перенаправляет его туда.
Для HTTPS клиент открывает туннель командой `CONNECT`, а сервер читает трафик внутри него с помощью сертификата, который
подписывает сам; клиент должен доверять центру сертификации (CA) сервера, как показывает раздел [Доверие к CA
сервера](#доверие-к-ca-сервера).
Команда `CONNECT`, отправленная внутри потока HTTP/2, обслуживается так же: сервер отвечает `200`, и поток несёт туннель с той же
проверкой прокси-аутентификации, что и у `CONNECT` по HTTP/1.1.

### Утилиты командной строки и среды выполнения

Большинство инструментов берут прокси из параметра или из переменных окружения `HTTP_PROXY` и `HTTPS_PROXY`:

```bash nocheck
curl -x http://localhost:1080 http://localhost:8081/inventory/42
export HTTP_PROXY=http://localhost:1080 HTTPS_PROXY=http://localhost:1080
```

(В проверке примеров нет сервиса на порту 8081, поэтому этот блок она не запускает.) Узнайте, как ваша среда выполнения
обращается с локальными адресами: `net/http` в Go никогда не проксирует запрос к `localhost` или адресу обратной петли, а
`NO_PROXY` отключает прокси для перечисленных в нём хостов.

### Вся JVM

Задайте свойства прокси JDK при запуске JVM:

```text
-Dhttp.proxyHost=localhost -Dhttp.proxyPort=1080
-Dhttps.proxyHost=localhost -Dhttps.proxyPort=1080
-Dhttp.nonProxyHosts=
```

`HttpURLConnection`, `java.net.http.HttpClient` и каждая библиотека, которая обращается к `ProxySelector` по умолчанию,
затем используют сервер. JDK по умолчанию не использует прокси для `localhost` и `127.*`; пустое `http.nonProxyHosts`
отключает это, что нужно, пока сервис работает на вашей машине. Клиенты со своим кодом соединений (Apache HttpClient, Jetty,
Reactor Netty) игнорируют эти свойства, если им не сказано иное, и настраиваются так, как описано ниже.

### Встроенные клиенты Java

`java.net.http.HttpClient`, начиная с Java 11:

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

Билдер принимает прокси как хост, в версиях 4 и 5:

```java
import org.apache.http.HttpHost;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;

CloseableHttpClient client = HttpClients.custom()
    .setProxy(new HttpHost("localhost", 1080))
    .build();
```

В версии 5 классы находятся в `org.apache.hc.core5.http.HttpHost` и `org.apache.hc.client5.http.impl.classic`.

### Spring RestTemplate

Фабрика запросов по умолчанию принимает `java.net.Proxy`:

```java
import java.net.InetSocketAddress;
import java.net.Proxy;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
factory.setProxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("localhost", 1080)));
RestTemplate restTemplate = new RestTemplate(factory);
```

`RestTemplate`, построенный на Apache HttpClient, принимает клиент, показанный выше, через
`HttpComponentsClientHttpRequestFactory`.

### Spring WebClient

`WebClient` на Reactor Netty задаёт прокси у клиента Netty:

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

Для HTTPS добавьте к клиенту Netty `.secure(ssl -> ssl.sslContext(sslContext))`, с `SslContext` из
`SslContextBuilder.forClient().trustManager(new File("mock-server-ca.pem")).build()` Netty.

### Google HTTP Client

`NetHttpTransport` принимает `java.net.Proxy`:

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

В Jetty 9 прокси добавляется через `getProxyConfiguration().getProxies().add(...)`.

### Клиент Jersey

Настройке прокси в Jersey нужен коннектор, который её поддерживает, например коннектор Apache:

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

В Jakarta EE `ClientBuilder` и `Client` находятся в `jakarta.ws.rs.client`.

### AsyncHttpClient

```java
import static org.asynchttpclient.Dsl.asyncHttpClient;
import static org.asynchttpclient.Dsl.config;
import static org.asynchttpclient.Dsl.proxyServer;

import org.asynchttpclient.AsyncHttpClient;

AsyncHttpClient client = asyncHttpClient(config().setProxyServer(proxyServer("localhost", 1080)));
```

### Mac и его браузеры

macOS отправляет трафик Safari, Chrome и каждого приложения, использующего системные настройки, через прокси, который
задаётся в **System Settings → Network**: выберите сетевую службу (скажем, Wi-Fi), затем **Details… → Proxies** и включите

- **Web proxy (HTTP)**, сервер `localhost`, порт `1080`;
- **Secure web proxy (HTTPS)**, тот же сервер и порт.

В macOS 12 и более ранних те же настройки находятся в **System Preferences → Network → Advanced… → Proxies**. У Firefox
свои, в **Settings → Network Settings**, и он может использовать системные. Для HTTPS добавьте CA сервера в связку ключей
(или в хранилище сертификатов Firefox) и доверяйте ему.

## Прокси SOCKS

Прокси SOCKS переносит любое TCP-соединение, поэтому может принять каждый сокет JVM или машины. Сервер читает SOCKS4 и
SOCKS5 на своём единственном порту; внутри туннеля он читает HTTP, а HTTPS — как для веб-прокси.

```bash nocheck
curl --socks5-hostname localhost:1080 http://localhost:8081/inventory/42
```

### Вся JVM, через SOCKS

```text
-DsocksProxyHost=localhost -DsocksProxyPort=1080
```

Каждый сокет, который JVM открывает без собственного прокси, затем проходит через сервер.

### Клиенты Java через SOCKS

`java.net.Proxy` типа `SOCKS` работает везде, где клиент его принимает, например в `HttpURLConnection` и `NetHttpTransport`
из Google HTTP Client:

```java
Proxy proxy = new Proxy(Proxy.Type.SOCKS, new InetSocketAddress("localhost", 1080));
HttpURLConnection connection =
    (HttpURLConnection) new URL("http://localhost:8081/inventory/42").openConnection(proxy);
```

У Apache HttpClient настройки SOCKS нет: зарегистрируйте `ConnectionSocketFactory`, у которой `createSocket` возвращает
`new Socket(proxy)` для этого `proxy`, или используйте свойства для всей JVM, описанные выше.

### Mac через SOCKS

В **System Settings → Network → (служба) → Details… → Proxies** включите **SOCKS proxy**, сервер `localhost`, порт `1080`.
Каждое приложение, следующее системным настройкам, затем подключается через сервер.

## Доверие к CA сервера

Чтобы читать HTTPS, сервер отвечает на каждое туннелируемое TLS-соединение сертификатом для запрошенного хоста,
подписанным его центром сертификации. Получите сертификат CA с сервера:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Затем добавьте его в доверенные там, где его ищет клиент:

| Клиент | Как он доверяет `mock-server-ca.pem` |
| --- | --- |
| `curl` | `--cacert mock-server-ca.pem` |
| Python (`requests`) | `REQUESTS_CA_BUNDLE=mock-server-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=mock-server-ca.pem` |
| инструменты на основе OpenSSL | `SSL_CERT_FILE=mock-server-ca.pem` |
| JVM | хранилище доверия с ним, ниже |
| macOS и её браузеры | Keychain Access: импортируйте его и задайте *Always Trust* |

Для JVM импортируйте его в хранилище доверия и укажите JVM это хранилище:

```sh
keytool -importcert -noprompt -alias mock-server -file mock-server-ca.pem \
  -keystore mock-server-truststore.p12 -storepass changeit
java -Djavax.net.ssl.trustStore=mock-server-truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit ...
```

Встроенный CA одинаков в каждой копии сервера, а его закрытый ключ общедоступен: доверяйте ему только на машине,
используемой для тестов. `mock-server run --proxy-setup` создаёт собственный CA сервера и печатает перечисленные выше
переменные в готовом для вставки виде; [TLS](tls.md) описывает все настройки сертификатов.

## Проверьте, что всё работает

Отправьте запрос так, как это делает тестируемый код, затем спросите у сервера, что он увидел:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/.*" }'
```

Пустой список (`[]`) означает, что запрос не прошёл через сервер: клиент обошёл прокси (исключение для `localhost`,
`NO_PROXY`) или обращается по другому адресу. Дальше читайте [Отладка проксируемого
трафика](debugging-proxied-traffic.md).
