# TLS и HTTPS

<!-- languages:begin -->
[English](../../../guide/tls.md) · **Русский** · [中文](../../zh/guide/tls.md) · [Español](../../es/guide/tls.md)
<!-- languages:end -->
<!-- translation of docs/guide/tls.md: da5875f78d94 -->

mock-server говорит по HTTPS на том же порту, что и по HTTP, поэтому код, который обращается к сервису по адресу
`https://`, может обратиться к серверу. Эта страница показывает, как сделать так, чтобы ваш клиент доверял сертификату
сервера, как потребовать клиентские сертификаты, как отвечать каждому клиенту по его сертификату и как сервер говорит по
TLS с настоящими сервисами, на которые перенаправляет запросы.

```mermaid
flowchart LR
    accTitle: Где используется TLS вокруг mock-server
    accDescr: Ваш код подключается к mock-server по TLS и доверяет центру сертификации, подписавшему его сертификат; mock-server подключается по TLS к сервисам, на которые перенаправляет запросы, и решает, каким из их сертификатов доверять.
    C["Ваш код"] -->|"HTTPS, сертификат сервера, при необходимости ваш клиентский сертификат"| M["mock-server, порт 1080"]
    M -->|"HTTPS при перенаправлении или проксировании"| U["Настоящий сервис"]
```

Примеры построены вокруг кода, который списывает деньги с карт через платёжный сервис по адресу
`https://payments.example.com` запросом `POST /charges`.

## Вызовите сервер по HTTPS

Имитируйте платёжный сервис:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/charges" },
  "httpResponse": { "statusCode": 201, "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}" }
}'
```

Вызовите его по HTTPS на том же порту. `-k` говорит curl не проверять сертификат, для этой первой попытки:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

Сервер распознаёт соединение TLS по первым байтам и отвечает на него сертификатом, который сам создаёт и подписывает своим
**центром сертификации** (CA). HTTP/2 согласуется, когда его предлагает клиент. Control plane тоже работает по HTTPS: каждый
путь `/mockserver/` отвечает и на `https://`, как на `http://`.

Сервер всегда завершает TLS сам. Когда он проксирует HTTPS, он расшифровывает запрос, сопоставляет и записывает его и
открывает новое соединение TLS с настоящим сервисом: чтобы сопоставить запрос, ему нужно его видеть. Сквозной передачи
зашифрованного трафика нет.

## Доверьтесь сертификату сервера

Ваш клиент принимает сертификат сервера, когда доверяет центру сертификации, который его подписал. Запросите этот центр у
сервера:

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

При запуске сервер также записывает сертификат в `mockserver-ca.pem` в своём рабочем каталоге и пишет в журнал, где именно.
С `Accept: text/plain` та же конечная точка отвечает строками `export` для `HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`,
`SSL_CERT_FILE` и `REQUESTS_CA_BUNDLE`, готовыми для вставки в оболочку. curl проверяет сертификат, когда ему передан центр
сертификации:

```bash status=200,201
curl -s --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://localhost:1080/charges
```

Как передать центр сертификации клиентам каждого вида:

| Клиент | Как довериться центру сертификации |
| --- | --- |
| curl | `--cacert mockserver-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem` |
| Python `requests` | `REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem` |
| Инструменты на OpenSSL, Go, Ruby | `SSL_CERT_FILE=/path/to/mockserver-ca.pem` (это заменяет системные корневые сертификаты для этого процесса) |
| Вся JVM | `keytool -importcert -noprompt -alias mock-server-ca -file mockserver-ca.pem -keystore "$JAVA_HOME/lib/security/cacerts" -storepass changeit` |
| Один HTTP-клиент Java | `SSLContext`, построенный из файла, ниже |
| Операционная система | её хранилище сертификатов, только с собственным центром сертификации ([ниже](#используйте-собственный-центр-сертификации)) |

В Java постройте хранилище доверия с этим центром сертификации и передайте его `SSLContext` единственному клиенту, который
вызывает сервер, оставив остальную JVM как есть:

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

Браузеры подходят плохо: они применяют Certificate Transparency и закрепляют сертификаты некоторых сайтов, поэтому
отвергают созданные сертификаты для многих хостов, даже если доверяют центру сертификации.

### Используйте собственный центр сертификации

Пока вы не настроили свой, сервер подписывает центром сертификации, который поставляется вместе с ним, одним и тем же в
каждой копии, с публичным закрытым ключом: `usingDefaultCa` равен `true`, и сервер предупреждает об этом при запуске. Это
нормально для клиента, который доверяет ему на один прогон тестов. Никогда не добавляйте его в хранилище доверия
операционной системы или браузера: тогда любой сможет подписать сертификат, который ваша машина примет для любого сайта,
включая сайт вашего банка.

Для чего-либо более долговечного дайте серверу центр сертификации, которого нет ни у кого другого. Либо пусть он создаст
его один раз в каталоге, который вы сохраняете:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.dynamicallyCreateCertificateAuthorityCertificate=true \
  -Dmockserver.directoryToSaveDynamicSSLCertificate=/var/lib/mock-server/ca \
  -Dmockserver.proactivelyInitialiseTLS=true
```

Тогда в каталоге окажутся `CertificateAuthorityCertificate.pem`, `PKCS8CertificateAuthorityPrivateKey.pem` и
`mockserver-ca.pem`; перезапуск с тем же каталогом использует их повторно, а `usingDefaultCa` становится `false`.
`proactivelyInitialiseTLS` создаёт их и загружает любые заданные вами ключ и сертификат при запуске, а не при первом
соединении TLS, так что ошибка видна сразу. `mock-server run --proxy-setup` делает то же одним флагом и выводит строки
оболочки для доверия.

Или принесите центр сертификации, который уже выдаёт ваша организация, через `certificateAuthorityCertificate` и
`certificateAuthorityPrivateKey`. Чтобы предъявлять фиксированный сертификат сервера вместо создаваемых, задайте
`x509CertificatePath` (сертификат, затем после него центр сертификации) и `privateKeyPath`; каждый игнорируется без
другого, а `certificateAuthorityCertificate` должен быть центром сертификации, подписавшим его. Ключи — PEM, PKCS#8
(`BEGIN PRIVATE KEY`) или PKCS#1 (`BEGIN RSA PRIVATE KEY`).

## Отвечайте для любого имени хоста

Клиент проверяет, что сертификат называет хост, к которому он подключился. Создаваемый сертификат сервера для начала
называет `localhost`, `127.0.0.1` и `0.0.0.0` и добавляет каждое новое имя хоста, которое видит:

- в Server Name Indication рукопожатия TLS, так что первое соединение с новым именем уже получает сертификат для него;
- в заголовке `Host` запроса или в сопоставителе запроса ожидания;
- в `sslSubjectAlternativeNameDomains` и `sslSubjectAlternativeNameIps`.

Тестируемый код может сохранить свой настоящий адрес. Направьте имя на сервер, и он получит сертификат для этого имени
(пример при проверке не выполняется, так как называет второй хост):

```sh nocheck
curl -s --resolve payments.example.com:1080:127.0.0.1 \
  --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://payments.example.com:1080/charges
```

Имя, которое сервер узнаёт только из заголовка `Host`, приходит после рукопожатия: этот первый запрос не проходит
проверку клиента, а последующие проходят. Перечислите такие имена заранее в `sslSubjectAlternativeNameDomains`. Другие
настройки создаваемого сертификата:

- `sslCertificateDomainName` (по умолчанию `localhost`) — его Common Name и первое имя.
- `preventCertificateDynamicUpdate` запрещает ему узнавать имена и сохраняет его как `Certificate.pem` и
  `PKCS8PrivateKey.pem` в `directoryToSaveDynamicSSLCertificate`.
- `maxSubjectAlternativeNames` (по умолчанию `100`) ограничивает число узнаваемых имён, чтобы клиент, выдумывающий имена,
  не мог раздувать его без предела; сверх ограничения уходит самое старое узнанное имя с предупреждением. Заданные имена
  не отбрасываются никогда.
- Он действителен `sslCertificateLeafValidityInDays` дней (по умолчанию `397`, в пределах 825 дней, которые принимают
  платформы Apple) и обновляется задолго до истечения. Центр сертификации, который создаёт сервер, действителен 10 лет.

## Потребуйте клиентские сертификаты

При включённом **взаимном TLS** (mTLS) каждое соединение должно предъявить клиентский сертификат, подписанный названным
вами центром сертификации. Чтобы потребовать его только для control plane, см.
[Аутентификацию control plane](control-plane-auth.md).

### Создайте центр сертификации и клиентские сертификаты

Один центр сертификации может подписывать и сертификат сервера, и клиентские. С OpenSSL:

```sh nocheck
# центр сертификации
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Payments Test CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -keyout ca-key.pem -out ca.pem

# клиентский сертификат для сервиса оформления заказа
openssl req -newkey rsa:2048 -nodes -subj "/CN=checkout" -keyout checkout-key.pem -out checkout.csr
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=clientAuth\n' > client.ext
openssl x509 -req -in checkout.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 365 \
  -extfile client.ext -out checkout.pem
```

CFSSL или PKI вашей организации подходят не хуже; важны файлы: сертификат центра сертификации и сертификат и ключ PKCS#8
или PKCS#1 каждого клиента. Преобразуйте ключ PKCS#1 командой
`openssl pkcs8 -topk8 -inform PEM -in key.pem -out key-pkcs8.pem -nocrypt`, если клиенту нужен PKCS#8.

### Запустите сервер с mTLS

```sh nocheck
docker run --rm -p 1080:1080 -v "$PWD:/certs:ro" \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY=/certs/ca-key.pem \
  quay.io/oxidestack/mock-server:9.2.1
```

Здесь сервер подписывает и собственные сертификаты вашим центром сертификации, так что клиенты доверяют одному центру для
обоих направлений. Затем:

```sh nocheck
curl --cacert ca.pem --cert checkout.pem --key checkout-key.pem -X POST https://localhost:1080/charges
```

- С сертификатом запрос обрабатывается как обычно; теперь сертификат нужен и control plane.
- Без него или с сертификатом, который ваш центр сертификации не подписывал, рукопожатие TLS не удаётся, и curl сообщает
  оповещение вроде `certificate required` или `bad certificate`. Сервер пишет первую ошибку с каждого клиентского адреса как
  предупреждение с вероятной причиной, последующие — на уровне `DEBUG`.
- По обычному HTTP ответ — `426 Upgrade Required` с `Upgrade: TLS/1.2, HTTP/1.1`.

### Какие клиентские сертификаты принимаются

Сервер принимает клиентские сертификаты, подписанные центром сертификации из `tlsMutualAuthenticationCertificateChain`, и
собственным центром сертификации, кроме того, что поставляется вместе с сервером: его закрытый ключ публичен, так что
любой мог бы подписать им сертификат. Сервер не запускается с включённым mTLS, если стал бы доверять этому центру
сертификации (нет ни цепочки, ни собственного центра, или этот центр в цепочке), и отвечает `400` на
`PUT /mockserver/configuration`, который привёл бы к этому, называя способ исправления. Помогает любое из этого:

- собственный центр сертификации сервера, `certificateAuthorityCertificate` и `certificateAuthorityPrivateKey`, как выше;
- `dynamicallyCreateCertificateAuthorityCertificate=true`;
- `tlsMutualAuthenticationCertificateChain`, заданный центром сертификации, который подписывает ваши клиентские
  сертификаты; если сервер всё ещё на поставляемом центре, доверяется только цепочка.

Только для одноразового локального теста `tlsMutualAuthenticationAllowBundledCa=true` позволяет mTLS доверять
поставляемому центру сертификации. Тогда сервер предупреждает всякий раз, когда этот центр становится доверенным (при
запуске, после изменения конфигурации, при каждой пересборке контекста TLS), потому что проходит любой сертификат, который
кто угодно создал с любым именем, и он удовлетворяет и любому сопоставителю клиентского сертификата. Задаётся только при
запуске и действует для HTTPS и HTTP/3.

## Отвечайте каждому клиенту по его сертификату

Ожидание может сопоставляться с сертификатом, который клиент предъявил по взаимному TLS, чтобы по-разному отвечать
сервисам или проверять, кто вызвал. Его сопоставитель `clientCertificate` проверяет собственный сертификат клиента по:

- `subject`: Common Name, всему субъекту (`CN=checkout`) или любому Subject Alternative Name (DNS, IP, email, URI);
- `issuer`: Common Name или полному имени выдавшего центра сертификации;
- `fingerprintSha256`: двоеточия, пробелы и регистр букв игнорируются.

Каждый принимает строку, регулярное выражение или `!` перед ними для отрицания. Запрос без клиентского сертификата
никогда не совпадает с сопоставителем `clientCertificate`, а ожидание без него совпадает с любым предъявленным
сертификатом. Сопоставитель выбирает ожидания; он не включает mTLS.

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

# в клиенте Python нет поля для сопоставителя клиентского сертификата: отправьте ожидание как JSON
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

На сервере с включённым mTLS запрос сервиса оформления заказа получает этот ответ; запрос другого клиента получает ответ
из раздела [Вызовите сервер по HTTPS](#вызовите-сервер-по-https). По соединению без клиентского сертификата, как здесь,
ожидание не совпадает никогда:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

## Подключите тестовый код по TLS

Каждый клиент подключается по HTTPS, когда ему так сказано, проверяет сертификат сервера и предъявляет клиентский
сертификат, когда сервер его требует:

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

// tls = true; центр сертификации проверяет сертификат сервера; параметры предъявляют клиентский сертификат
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

Для них нужны сертификаты и сервер, запущенный с ними, поэтому пример при проверке не выполняется.

Клиент Java проверяет сертификат сервера по центрам сертификации JVM по умолчанию и центру из своего свойства
`certificateAuthorityCertificate`; задайте это свойство в JVM, которая запускает клиент, центром сертификации сервера,
использующего другой. При включённом mTLS control plane он доверяет только центрам из
`controlPlaneTLSMutualAuthenticationCAChain`, куда тогда должен входить центр, подписавший сертификат сервера. Какие он
использует, он пишет на уровне `INFO` при первом запросе. Его WebSocket для обратных вызовов и точек останова проверяют
сервер и предъявляют сертификат так же. Настройки перенаправления сервера, такие как
`forwardProxyTLSX509CertificatesTrustManagerType`, к клиенту не относятся.

Клиент Ruby подключается по HTTPS и проверяет сервер центром сертификации, но не может предъявить клиентский сертификат:
там, где Ruby должен пройти mTLS, используйте `curl` или обратный прокси.

```ruby
client = MockServer::Client.new('localhost', 1080, secure: true, ca_cert_path: 'ca.pem')
```

## Перенаправление на сервисы по HTTPS

Когда ожидание перенаправляет запрос на сервис `https://` или сервер проксирует на него, сервер — клиент TLS. Чему он
доверяет, определяет `forwardProxyTLSX509CertificatesTrustManagerType`:

| Значение | Сервер доверяет | Проверка имени хоста |
| --- | --- | --- |
| `ANY` (по умолчанию) | любому сертификату | нет |
| `JVM` | корневым сертификатам стандартного хранилища доверия Java, проверяемым собственной библиотекой TLS этого сервера ([расхождения](../../../divergences.md)) | да |
| `CUSTOM` | центрам сертификации из `forwardProxyTLSCustomTrustX509Certificates`, файла PEM | да |

`forwardProxyTLSHostnameVerificationEnabled=false` сохраняет проверку цепочки `JVM` или `CUSTOM`, но пропускает имя
хоста, для тестового сервиса, сертификат которого называет другой хост. За корпоративным прокси, инспектирующим TLS,
используйте `CUSTOM` с центром сертификации прокси; `JAVA_OPTS` на сервер не влияет.

Когда соединение TLS с сервисом не удаётся (недоверенный сертификат, неверное имя хоста, сервис, не говорящий по TLS или
закрывающий соединение во время рукопожатия, рукопожатие медленнее `socketConnectionTimeoutInMillis`), запрос получает
`502 Bad Gateway` с причиной в теле и записывается в журнал как ошибка:

```text
TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...
TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake
```

Второй вариант — также способ, которым некоторые сервисы отвергают версию TLS или набор шифров.

### Предъявите сервису клиентский сертификат

Когда настоящий сервис требует взаимный TLS, дайте серверу сертификат для предъявления: `forwardProxyCertificateChain` и
`forwardProxyPrivateKey` для каждого сервиса или `forwardProxyClientCertificatesByHost` для каждого хоста:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.forwardProxyClientCertificatesByHost="payments.example.com=/certs/payments-chain.pem;/certs/payments-key.pem,ledger.example.com=/certs/ledger-chain.pem;/certs/ledger-key.pem"
```

Хост, которого нет в списке (сопоставление без учёта регистра), получает фиксированную пару или, если её нет,
собственный созданный сертификат сервера. Если заданные ключ или цепочка не являются корректным PEM, каждое перенаправление
по TLS получает ответ `502` с
`connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`; такое
перенаправление не повторяется и не учитывается в размыкателе цепи перенаправления.

## Когда TLS не работает

| Симптом | Причина и способ исправления |
| --- | --- |
| Клиент отвергает сертификат сервера | Он не доверяет центру сертификации сервера: [Доверьтесь сертификату сервера](#доверьтесь-сертификату-сервера). Сервер пишет в журнал неудавшееся рукопожатие с вероятной причиной. |
| Первый запрос к новому имени хоста не проходит, последующие проходят | Имя пришло только в заголовке `Host`: перечислите его в `sslSubjectAlternativeNameDomains`. |
| Сброс соединения или обрыв канала | Истёк один из ваших сертификатов; у клиента и сервера нет общей версии TLS (`tlsProtocols`); или между ними стоит прокси, инспектирующий TLS, и клиенту тоже нужен его центр сертификации. |
| Клиент, говорящий только по TLS 1.0 или 1.1, не может подключиться | Задайте `tlsProtocols=TLSv1,TLSv1.1,TLSv1.2` и `tlsAllowInsecureProtocols=true`: нужны оба. |
| `426 Upgrade Required` | mTLS включён: используйте `https://` и клиентский сертификат. |
| `bad certificate` или сбой рукопожатия при mTLS | Клиентский сертификат не подписан центром сертификации из цепочки, истёк, или у curl нет `--cert` или `--key`. |
| Цепочка сертификатов сервера отвергается при запуске | `x509CertificatePath` не подписан `certificateAuthorityCertificate`, или в файле нет центра сертификации после сертификата (`cat server.pem ca.pem > server-chain.pem`), или ключ в другом формате: преобразуйте его в PKCS#8. |
| Клиент Java падает с `the trustAnchors parameter must be non-empty` | Собственное хранилище доверия JVM пусто, что часто бывает в облегчённых образах: установите пакет `ca-certificates-java` (Debian, Ubuntu) или `java-cacerts` (Alpine). |

Режима FIPS 140 нет: сервер не заявляет соответствия FIPS для своей криптографии.

## Справочник

Каждое свойство задаётся переменной окружения, параметром `-Dmockserver.<name>=` или строкой файла свойств
([Конфигурация](configuration.md)). Пути указывают на файлы PEM.

| Свойство | Переменная окружения | По умолчанию | Значение |
| --- | --- | --- | --- |
| `tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | `TLSv1.2,TLSv1.3` | Версии TLS, входящие и исходящие. |
| `tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | `false` | Оставлять TLS 1.0 и 1.1, когда их перечисляет `tlsProtocols`; иначе они убираются. |
| `dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | `false` | Один раз создать собственный центр сертификации сервера. |
| `directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | `.` | Куда сохраняются этот центр сертификации и фиксированный созданный сертификат. Задаётся только при запуске. |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | Создать центр сертификации и загрузить ключи и сертификаты при запуске. |
| `certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | поставляемый центр сертификации | Центр сертификации, подписывающий сертификаты сервера. |
| `certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | ключ поставляемого центра сертификации | Его ключ, PKCS#8 или PKCS#1. |
| `x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | нет | Фиксированный сертификат сервера, после него центр сертификации. |
| `privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | нет | Его ключ. |
| `sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | `localhost` | Common Name и первое имя создаваемого сертификата. |
| `sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | `localhost` | Имена хостов, которые он содержит всегда. |
| `sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | `127.0.0.1,0.0.0.0` | Адреса, которые он содержит всегда. |
| `preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | `false` | Не узнавать новые имена. |
| `maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | `100` | Наибольшее число узнаваемых имён. |
| `sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | `397` | Срок действия создаваемого сертификата; `0` или меньше означает значение по умолчанию. |
| `tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | `false` | Требовать клиентский сертификат в каждом соединении. |
| `tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | нет | Центры сертификации, подписывающие клиентские сертификаты. В JVM клиента Java также центры, которым он доверяет для сервера, как для сертификата балансировщика нагрузки. |
| `tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | `false` | Позволить mTLS доверять поставляемому центру сертификации. Небезопасно; задаётся только при запуске. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | `ANY` | `ANY`, `JVM` или `CUSTOM`. |
| `forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | нет | Центры сертификации, которым доверяет `CUSTOM`. |
| `forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | `true` | Проверять имя хоста сервиса при `JVM` и `CUSTOM`. |
| `forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | нет | Клиентский сертификат, предъявляемый сервисам. |
| `forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | нет | Его ключ. |
| `forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | нет | Записи `host=chain;key` через запятую. |

Собственные настройки сертификатов control plane описаны в [Аутентификации control plane](control-plane-auth.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| требовать сертификаты, токены или пароли только для control plane | [Аутентификация control plane](control-plane-auth.md) |
| перехватывать HTTPS-трафик клиента как прокси | [Начало работы с проксированием](proxy.md) |
| отдавать HTTP/3 поверх QUIC | [HTTP/3](http3.md) |
| имитировать конечные точки токенов провайдера удостоверений | [OAuth2](oauth2.md) |
