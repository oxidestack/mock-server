# TLS y HTTPS

<!-- languages:begin -->
[English](../../../guide/tls.md) · [Русский](../../ru/guide/tls.md) · [中文](../../zh/guide/tls.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/tls.md: da5875f78d94 -->

mock-server habla HTTPS en el mismo puerto que HTTP, de modo que el código que llama a un servicio en una dirección
`https://` puede llamar al servidor en su lugar. Esta página muestra cómo hacer que tu cliente confíe en el certificado
del servidor, cómo exigir certificados de cliente, cómo responder a cada cliente según su certificado y cómo habla TLS el
servidor con los servicios reales a los que reenvía.

```mermaid
flowchart LR
    accTitle: Dónde se usa TLS alrededor de mock-server
    accDescr: Tu código se conecta a mock-server por TLS y confía en la CA que firmó su certificado; mock-server se conecta por TLS a los servicios a los que reenvía y decide en cuáles de sus certificados confiar.
    C["Tu código"] -->|"HTTPS, el certificado del servidor, opcionalmente tu certificado de cliente"| M["mock-server, puerto 1080"]
    M -->|"HTTPS al reenviar o actuar como proxy"| U["El servicio real"]
```

Los ejemplos siguen un código que cobra tarjetas a través de un servicio de pagos en `https://payments.example.com`, con
`POST /charges`.

## Llamar al servidor por HTTPS

Simula el servicio de pagos:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/charges" },
  "httpResponse": { "statusCode": 201, "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}" }
}'
```

Llámalo por HTTPS, en el mismo puerto. `-k` indica a curl que no compruebe el certificado, para esta primera prueba:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

El servidor reconoce una conexión TLS por sus primeros bytes y la responde con un certificado que genera él mismo, firmado
por su **autoridad certificadora** (CA). HTTP/2 se negocia cuando el cliente lo ofrece. El plano de control también
funciona por HTTPS: cada ruta `/mockserver/` responde en `https://` igual que en `http://`.

El servidor siempre termina TLS él mismo. Cuando actúa como proxy de HTTPS, descifra la petición, la compara con las
expectativas y la registra, y abre una nueva conexión TLS con el servicio real: necesita ver la petición para compararla.
No hay paso directo del tráfico cifrado.

## Confiar en el certificado del servidor

Tu cliente acepta el certificado del servidor cuando confía en la CA que lo firmó. Pide esa CA al servidor:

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

Al arrancar, el servidor también escribe el certificado en `mockserver-ca.pem` en su directorio de trabajo y registra
dónde. Con `Accept: text/plain`, el mismo endpoint responde con líneas `export` para `HTTPS_PROXY`,
`NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` y `REQUESTS_CA_BUNDLE`, listas para pegar en un shell. curl comprueba el
certificado cuando se le da la CA:

```bash status=200,201
curl -s --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://localhost:1080/charges
```

Cómo dar la CA a cada tipo de cliente:

| Cliente | Confiar en la CA mediante |
| --- | --- |
| curl | `--cacert mockserver-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem` |
| Python `requests` | `REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem` |
| Herramientas basadas en OpenSSL, Go, Ruby | `SSL_CERT_FILE=/path/to/mockserver-ca.pem` (esto reemplaza las raíces del sistema para ese proceso) |
| Toda una JVM | `keytool -importcert -noprompt -alias mock-server-ca -file mockserver-ca.pem -keystore "$JAVA_HOME/lib/security/cacerts" -storepass changeit` |
| Un cliente HTTP de Java | un `SSLContext` construido a partir del archivo, abajo |
| El sistema operativo | su almacén de certificados, solo con una CA propia ([abajo](#usar-una-ca-propia)) |

En Java, construye un almacén de confianza con la CA y pasa su `SSLContext` al único cliente que llama al servidor,
dejando el resto de la JVM como está:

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

Los navegadores encajan mal: aplican Certificate Transparency y fijan los certificados de algunos sitios, así que
rechazan los certificados generados para muchos hosts aunque confíen en la CA.

### Usar una CA propia

Hasta que configures una, el servidor firma con una CA que viene con él, la misma en todas las copias, cuya clave privada
es pública: `usingDefaultCa` es `true` y el servidor avisa al arrancar. Eso está bien para un cliente que confía en ella
durante una ejecución de pruebas. No la añadas nunca al almacén de confianza de tu sistema operativo ni de tu navegador:
cualquiera podría entonces firmar un certificado que tu máquina aceptaría para cualquier sitio, el de tu banco incluido.

Para cualquier cosa de más larga vida, da al servidor una CA que nadie más tenga. O deja que cree una, una sola vez, en un
directorio que conserves:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.dynamicallyCreateCertificateAuthorityCertificate=true \
  -Dmockserver.directoryToSaveDynamicSSLCertificate=/var/lib/mock-server/ca \
  -Dmockserver.proactivelyInitialiseTLS=true
```

El directorio contiene entonces `CertificateAuthorityCertificate.pem`, `PKCS8CertificateAuthorityPrivateKey.pem` y
`mockserver-ca.pem`; un reinicio con el mismo directorio los reutiliza y `usingDefaultCa` pasa a `false`.
`proactivelyInitialiseTLS` los crea, y carga cualquier clave y certificado que hayas configurado, durante el arranque en
lugar de en la primera conexión TLS, de modo que un error se ve de inmediato. `mock-server run --proxy-setup` hace lo
mismo con una sola opción e imprime las líneas de shell para confiar en ella.

O trae una CA que tu organización ya emita, con `certificateAuthorityCertificate` y `certificateAuthorityPrivateKey`. Para
presentar un certificado de servidor fijo en lugar de los generados, establece `x509CertificatePath` (el certificado, y
después la CA) y `privateKeyPath`; cada uno se ignora sin el otro, y `certificateAuthorityCertificate` debe ser la CA que
lo firmó. Las claves son PEM, PKCS#8 (`BEGIN PRIVATE KEY`) o PKCS#1 (`BEGIN RSA PRIVATE KEY`).

## Responder para cada nombre de host

Un cliente comprueba que el certificado nombre el host al que se conectó. El certificado generado por el servidor nombra
para empezar `localhost`, `127.0.0.1` y `0.0.0.0`, y añade cada nombre de host nuevo que ve:

- en la Server Name Indication de un handshake TLS, de modo que la primera conexión a un nombre nuevo ya recibe un
  certificado para él;
- en la cabecera `Host` de una petición, o en el comparador de petición de una expectativa;
- en `sslSubjectAlternativeNameDomains` y `sslSubjectAlternativeNameIps`.

El código bajo prueba puede conservar su dirección real. Apunta el nombre al servidor y recibe un certificado para ese
nombre (la comprobación de ejemplos no ejecuta este, ya que nombra un segundo host):

```sh nocheck
curl -s --resolve payments.example.com:1080:127.0.0.1 \
  --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://payments.example.com:1080/charges
```

Un nombre que el servidor solo conoce por una cabecera `Host` llega después del handshake: esa primera petición no pasa
la comprobación del cliente, y las siguientes sí. Enumera de antemano esos nombres en `sslSubjectAlternativeNameDomains`.
Otros ajustes del certificado generado:

- `sslCertificateDomainName` (por defecto `localhost`) es su Common Name y su primer nombre.
- `preventCertificateDynamicUpdate` le impide aprender nombres, y lo guarda como `Certificate.pem` y
  `PKCS8PrivateKey.pem` en `directoryToSaveDynamicSSLCertificate`.
- `maxSubjectAlternativeNames` (por defecto `100`) limita los nombres que aprende, para que un cliente que invente
  nombres no pueda hacerlo crecer sin límite; superado el límite, se descarta el nombre aprendido más antiguo, con una
  advertencia. Los nombres configurados nunca se descartan.
- Es válido durante `sslCertificateLeafValidityInDays` (por defecto `397`, dentro de los 825 días que aceptan las
  plataformas de Apple) y se renueva mucho antes de que caduque. La CA que crea el servidor es válida durante 10 años.

## Exigir certificados de cliente

Con **TLS mutuo** (mTLS) activado, cada conexión debe presentar un certificado de cliente, firmado por una CA que tú
indiques. Para exigirlo solo en el plano de control, consulta [Autenticación del plano de control](control-plane-auth.md).

### Crear una CA y certificados de cliente

Una misma CA puede firmar tanto el certificado del servidor como los de los clientes. Con OpenSSL:

```sh nocheck
# la CA
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Payments Test CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -keyout ca-key.pem -out ca.pem

# un certificado de cliente para el servicio de checkout
openssl req -newkey rsa:2048 -nodes -subj "/CN=checkout" -keyout checkout-key.pem -out checkout.csr
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=clientAuth\n' > client.ext
openssl x509 -req -in checkout.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 365 \
  -extfile client.ext -out checkout.pem
```

CFSSL o la PKI de tu organización funcionan igual; lo que importa son los archivos: el certificado de la CA, y el
certificado y la clave PKCS#8 o PKCS#1 de cada cliente. Convierte una clave PKCS#1 con
`openssl pkcs8 -topk8 -inform PEM -in key.pem -out key-pkcs8.pem -nocrypt` si un cliente necesita PKCS#8.

### Arrancar el servidor con mTLS

```sh nocheck
docker run --rm -p 1080:1080 -v "$PWD:/certs:ro" \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY=/certs/ca-key.pem \
  quay.io/oxidestack/mock-server:9.2.1
```

Aquí el servidor también firma sus propios certificados con tu CA, de modo que los clientes confían en una sola CA para
ambos sentidos. Entonces:

```sh nocheck
curl --cacert ca.pem --cert checkout.pem --key checkout-key.pem -X POST https://localhost:1080/charges
```

- Con el certificado, la petición se procesa como de costumbre; ahora el plano de control también necesita el certificado.
- Sin él, o con uno que tu CA no firmó, el handshake TLS falla y curl informa de una alerta como `certificate required` o
  `bad certificate`. El servidor registra el primer fallo de cada dirección de cliente como una advertencia con la causa
  probable, y los siguientes con `DEBUG`.
- Por HTTP simple, la respuesta es `426 Upgrade Required`, con `Upgrade: TLS/1.2, HTTP/1.1`.

### Qué certificados de cliente se aceptan

El servidor acepta certificados de cliente firmados por una CA de `tlsMutualAuthenticationCertificateChain`, y por su
propia CA, salvo la CA que viene con el servidor: su clave privada es pública, así que cualquiera podría firmar un
certificado con ella. El servidor no arranca con mTLS activado cuando confiaría en esa CA (sin cadena y sin CA propia, o
con esa CA en la cadena), y responde `400` a un `PUT /mockserver/configuration` que llevaría a eso, indicando la
solución. Cualquiera de estas lo resuelve:

- una CA propia del servidor, `certificateAuthorityCertificate` y `certificateAuthorityPrivateKey`, como arriba;
- `dynamicallyCreateCertificateAuthorityCertificate=true`;
- `tlsMutualAuthenticationCertificateChain` apuntando a la CA que firma tus certificados de cliente; con el servidor aún
  en su CA incluida, solo se confía en la cadena.

Solo para una prueba local desechable, `tlsMutualAuthenticationAllowBundledCa=true` permite que mTLS confíe en la CA
incluida. El servidor avisa entonces cada vez que esa CA pasa a ser de confianza (al arrancar, tras un cambio de
configuración, cada vez que se reconstruye el contexto TLS), porque pasa cualquier certificado que cualquiera haga, con
cualquier nombre, y también satisface cualquier comparador de certificado de cliente. Se establece solo al arrancar y se
aplica a HTTPS y HTTP/3.

## Responder a cada cliente según su certificado

Una expectativa puede comparar el certificado que un cliente presentó por TLS mutuo, para responder de forma distinta a
los servicios o para comprobar cuál llamó. Su comparador `clientCertificate` examina el propio certificado del cliente
según:

- `subject`: el Common Name, el sujeto completo (`CN=checkout`) o cualquier Subject Alternative Name (DNS, IP, correo,
  URI);
- `issuer`: el Common Name o el nombre completo de la CA emisora;
- `fingerprintSha256`: se ignoran los dos puntos, los espacios y las mayúsculas y minúsculas.

Cada uno admite una cadena, una expresión regular o `!` delante para negarla. Una petición sin certificado de cliente
nunca coincide con un comparador `clientCertificate`, y una expectativa sin él coincide con cualquier certificado
presentado. El comparador selecciona expectativas; no activa mTLS.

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

# el cliente de Python no tiene campo para el comparador de certificado de cliente: envía la expectativa como JSON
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

En un servidor con mTLS activado, la petición del servicio de checkout recibe esta respuesta; la de otro cliente recibe la
de [Llamar al servidor por HTTPS](#llamar-al-servidor-por-https). En una conexión sin certificado de cliente, como aquí,
la expectativa nunca coincide:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

## Conectar el código de prueba por TLS

Cada cliente se conecta por HTTPS cuando se le indica, comprueba el certificado del servidor y presenta un certificado de
cliente cuando el servidor lo exige:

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

// tls = true; la CA comprueba el certificado del servidor; las opciones presentan un certificado de cliente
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

Estos necesitan los certificados y un servidor arrancado con ellos, por lo que la comprobación de ejemplos no los
ejecuta.

El cliente Java comprueba el certificado del servidor con las CA por defecto de la JVM más la CA de su propiedad
`certificateAuthorityCertificate`; establece esa propiedad, en la JVM que ejecuta el cliente, con la CA de un servidor
que use otra. Con mTLS del plano de control activado, solo confía en las CA de `controlPlaneTLSMutualAuthenticationCAChain`,
que entonces debe incluir la CA que firmó el certificado del servidor. Registra con `INFO` cuál usa, en su primera
petición. Sus WebSockets para callbacks y puntos de interrupción comprueban el servidor y presentan el certificado del
mismo modo. Los ajustes de reenvío del servidor, como `forwardProxyTLSX509CertificatesTrustManagerType`, no se aplican al
cliente.

El cliente Ruby se conecta por HTTPS y comprueba el servidor con una CA, pero no puede presentar un certificado de
cliente: usa `curl`, o un proxy inverso, donde Ruby deba pasar mTLS.

```ruby
client = MockServer::Client.new('localhost', 1080, secure: true, ca_cert_path: 'ca.pem')
```

## Reenviar a servicios por HTTPS

Cuando una expectativa reenvía, o el servidor actúa como proxy, a un servicio `https://`, el servidor es el cliente TLS.
En qué confía lo decide `forwardProxyTLSX509CertificatesTrustManagerType`:

| Valor | El servidor confía en | Nombre de host comprobado |
| --- | --- | --- |
| `ANY` (por defecto) | todos los certificados | no |
| `JVM` | las raíces de un almacén de confianza estándar de Java, comprobadas por la propia biblioteca TLS de este servidor ([divergencias](../../../divergences.md)) | sí |
| `CUSTOM` | las CA de `forwardProxyTLSCustomTrustX509Certificates`, un archivo PEM | sí |

`forwardProxyTLSHostnameVerificationEnabled=false` mantiene la comprobación de la cadena de `JVM` o `CUSTOM`, pero omite el
nombre de host, para un servicio de prueba cuyo certificado nombra otro host. Detrás de un proxy corporativo que inspecciona
TLS, usa `CUSTOM` con la CA del proxy; `JAVA_OPTS` no tiene efecto sobre el servidor.

Cuando falla la conexión TLS con el servicio (un certificado no confiable, un nombre de host erróneo, un servicio que no
habla TLS o que cierra la conexión durante el handshake, un handshake más lento que `socketConnectionTimeoutInMillis`), la
petición se responde `502 Bad Gateway`, con el motivo en el cuerpo, y se registra como error:

```text
TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...
TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake
```

El segundo es también la forma en que algunos servicios rechazan una versión de TLS o un cifrado.

### Presentar un certificado de cliente al servicio

Cuando el servicio real exige TLS mutuo, da al servidor un certificado que presentar: `forwardProxyCertificateChain` y
`forwardProxyPrivateKey` para todos los servicios, o `forwardProxyClientCertificatesByHost` por host:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.forwardProxyClientCertificatesByHost="payments.example.com=/certs/payments-chain.pem;/certs/payments-key.pem,ledger.example.com=/certs/ledger-chain.pem;/certs/ledger-key.pem"
```

Un host no listado (comparado sin distinguir mayúsculas y minúsculas) recibe el par fijo o, si no lo hay, el certificado
generado por el propio servidor. Si una clave o cadena configurada no es PEM válido, todo reenvío por TLS se responde `502`
con `connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`; un
reenvío así no se reintenta y no cuenta para el cortacircuitos de reenvío.

## Cuando TLS falla

| Síntoma | Causa y solución |
| --- | --- |
| El cliente rechaza el certificado del servidor | No confía en la CA del servidor: [Confiar en el certificado del servidor](#confiar-en-el-certificado-del-servidor). El servidor registra el handshake fallido con su causa probable. |
| La primera petición a un nombre de host nuevo falla y las siguientes pasan | El nombre llegó solo en una cabecera `Host`: enuméralo en `sslSubjectAlternativeNameDomains`. |
| Conexión restablecida o tubería rota | Ha caducado un certificado tuyo; el cliente y el servidor no comparten versión de TLS (`tlsProtocols`); o hay entre ellos un proxy que inspecciona TLS y el cliente necesita también su CA. |
| Un cliente que solo habla TLS 1.0 o 1.1 no puede conectarse | Establece `tlsProtocols=TLSv1,TLSv1.1,TLSv1.2` y `tlsAllowInsecureProtocols=true`: hacen falta ambos. |
| `426 Upgrade Required` | mTLS está activado: usa `https://` y un certificado de cliente. |
| `bad certificate` o un fallo de handshake con mTLS | El certificado de cliente no está firmado por una CA de la cadena, ha caducado, o a curl le faltan `--cert` o `--key`. |
| Se rechaza la cadena de certificados del servidor al arrancar | `x509CertificatePath` no fue firmado por `certificateAuthorityCertificate`, o al archivo le falta la CA después del certificado (`cat server.pem ca.pem > server-chain.pem`), o la clave está en otro formato: conviértela a PKCS#8. |
| Un cliente Java falla con `the trustAnchors parameter must be non-empty` | El propio almacén de confianza de la JVM está vacío, algo común en imágenes reducidas: instala el paquete `ca-certificates-java` (Debian, Ubuntu) o `java-cacerts` (Alpine). |

No hay modo FIPS 140: el servidor no hace ninguna afirmación FIPS sobre su criptografía.

## Referencia

Cada propiedad se establece como variable de entorno, como opción `-Dmockserver.<name>=` o como línea del archivo de
propiedades ([Configuración](configuration.md)). Las rutas nombran archivos PEM.

| Propiedad | Variable de entorno | Por defecto | Significado |
| --- | --- | --- | --- |
| `tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | `TLSv1.2,TLSv1.3` | Versiones de TLS, de entrada y de salida. |
| `tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | `false` | Conservar TLS 1.0 y 1.1 cuando `tlsProtocols` los enumera; si no, se eliminan. |
| `dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | `false` | Crear una CA propia del servidor, una sola vez. |
| `directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | `.` | Dónde se guardan esa CA y un certificado generado fijo. Se establece solo al arrancar. |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | Crear la CA y cargar claves y certificados al arrancar. |
| `certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | la CA incluida | La CA que firma los certificados del servidor. |
| `certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | la clave de la CA incluida | Su clave, PKCS#8 o PKCS#1. |
| `x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | ninguno | Un certificado de servidor fijo, con la CA después. |
| `privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | ninguno | Su clave. |
| `sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | `localhost` | Common Name y primer nombre del certificado generado. |
| `sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | `localhost` | Nombres de host que lleva siempre. |
| `sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | `127.0.0.1,0.0.0.0` | Direcciones que lleva siempre. |
| `preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | `false` | No aprender nombres nuevos. |
| `maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | `100` | Máximo de nombres aprendidos. |
| `sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | `397` | Validez del certificado generado; `0` o menos significa el valor por defecto. |
| `tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | `false` | Exigir un certificado de cliente en cada conexión. |
| `tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | ninguno | CA que firman certificados de cliente. En la JVM del cliente Java, también las CA en las que confía para el servidor, como para el certificado de un balanceador de carga. |
| `tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | `false` | Dejar que mTLS confíe en la CA incluida. Inseguro; se establece solo al arrancar. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | `ANY` | `ANY`, `JVM` o `CUSTOM`. |
| `forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | ninguno | Las CA en las que confía `CUSTOM`. |
| `forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | `true` | Comprobar el nombre de host del servicio con `JVM` y `CUSTOM`. |
| `forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | ninguno | El certificado de cliente presentado a los servicios. |
| `forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | ninguno | Su clave. |
| `forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | ninguno | Entradas `host=chain;key`, separadas por comas. |

Los ajustes de certificados propios del plano de control están en [Autenticación del plano de control](control-plane-auth.md).

## Adónde ir después

| Para | Lee |
| --- | --- |
| exigir certificados, tokens o contraseñas solo en el plano de control | [Autenticación del plano de control](control-plane-auth.md) |
| interceptar el tráfico HTTPS de un cliente como proxy | [Primeros pasos con el proxy](proxy.md) |
| servir HTTP/3 sobre QUIC | [HTTP/3](http3.md) |
| simular los endpoints de token de un proveedor de identidad | [OAuth2](oauth2.md) |
