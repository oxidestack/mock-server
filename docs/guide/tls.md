# HTTPS and TLS

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/tls.md) · [中文](../i18n/zh/guide/tls.md) · [Español](../i18n/es/guide/tls.md)
<!-- languages:end -->

mock-server speaks HTTPS on the same port as HTTP, so code that calls a service at an `https://` address can call the
server instead. This page shows how to get your client to trust the server's certificate, how to require client
certificates, how to answer each client by its certificate, and how the server talks TLS to the real services it
forwards to.

```mermaid
flowchart LR
    accTitle: Where TLS is used around mock-server
    accDescr: Your code connects to mock-server over TLS and trusts the CA that signed its certificate; mock-server connects over TLS to the services it forwards to and decides which of their certificates to trust.
    C["Your code"] -->|"HTTPS, the server's certificate, optionally your client certificate"| M["mock-server, port 1080"]
    M -->|"HTTPS when forwarding or proxying"| U["The real service"]
```

The examples follow code that charges cards through a payments service at `https://payments.example.com`, with
`POST /charges`.

## Call the server over HTTPS

Mock the payments service:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/charges" },
  "httpResponse": { "statusCode": 201, "body": "{\"id\": \"ch_1\", \"status\": \"succeeded\"}" }
}'
```

Call it over HTTPS, on the same port. `-k` tells curl not to check the certificate, for this first try:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

The server recognises a TLS connection by its first bytes and answers it with a certificate it generates, signed by
its **certificate authority** (CA). HTTP/2 is negotiated when the client offers it. The control plane works over
HTTPS too: every `/mockserver/` path answers on `https://` as on `http://`.

The server always ends TLS itself. When it proxies HTTPS, it decrypts the request, matches and records it, and opens
a new TLS connection to the real service: it needs to see the request to match it. There is no pass-through of
encrypted traffic.

## Trust the server's certificate

Your client accepts the server's certificate once it trusts the CA that signed it. Ask the server for that CA:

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

At start-up the server also writes the certificate to `mockserver-ca.pem` in its working directory and logs where.
With `Accept: text/plain`, the same endpoint answers with `export` lines for `HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`,
`SSL_CERT_FILE` and `REQUESTS_CA_BUNDLE`, ready to paste into a shell. curl checks the certificate when given the CA:

```bash status=200,201
curl -s --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://localhost:1080/charges
```

How to give each kind of client the CA:

| Client | Trust the CA by |
| --- | --- |
| curl | `--cacert mockserver-ca.pem` |
| Node.js | `NODE_EXTRA_CA_CERTS=/path/to/mockserver-ca.pem` |
| Python `requests` | `REQUESTS_CA_BUNDLE=/path/to/mockserver-ca.pem` |
| OpenSSL-based tools, Go, Ruby | `SSL_CERT_FILE=/path/to/mockserver-ca.pem` (this replaces the system roots for that process) |
| A whole JVM | `keytool -importcert -noprompt -alias mock-server-ca -file mockserver-ca.pem -keystore "$JAVA_HOME/lib/security/cacerts" -storepass changeit` |
| One Java HTTP client | an `SSLContext` built from the file, below |
| The operating system | its certificate store, only with a CA of your own ([below](#use-a-ca-of-your-own)) |

In Java, build a trust store holding the CA and give its `SSLContext` to the one client that calls the server, leaving
the rest of the JVM as it is:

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

Browsers are a poor fit: they enforce Certificate Transparency and pin the certificates of some sites, so they reject
generated certificates for many hosts even when they trust the CA.

### Use a CA of your own

Until you configure one, the server signs with a CA that ships with it, the same for every copy, whose private key is
public: `usingDefaultCa` is `true` and the server warns at start-up. That is fine for a client that trusts it for one
test run. Never add it to your operating system's or browser's trust store: anyone could then sign a certificate your
machine accepts for any site, your bank's included.

For anything longer-lived, give the server a CA nobody else has. Either let it create one, once, into a directory
you keep:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.dynamicallyCreateCertificateAuthorityCertificate=true \
  -Dmockserver.directoryToSaveDynamicSSLCertificate=/var/lib/mock-server/ca \
  -Dmockserver.proactivelyInitialiseTLS=true
```

The directory then holds `CertificateAuthorityCertificate.pem`, `PKCS8CertificateAuthorityPrivateKey.pem` and
`mockserver-ca.pem`; a restart with the same directory reuses them, and `usingDefaultCa` turns `false`.
`proactivelyInitialiseTLS` creates them, and loads any key and certificate you configured, during start-up rather than
at the first TLS connection, so a mistake shows at once. `mock-server run --proxy-setup` does the same in one flag and
prints the shell lines to trust it.

Or bring a CA your organisation already issues, with `certificateAuthorityCertificate` and
`certificateAuthorityPrivateKey`. To present a fixed server certificate instead of generated ones, set
`x509CertificatePath` (the certificate, then the CA after it) and `privateKeyPath`; each is ignored without the other,
and `certificateAuthorityCertificate` must be the CA that signed it. Keys are PEM, PKCS#8
(`BEGIN PRIVATE KEY`) or PKCS#1 (`BEGIN RSA PRIVATE KEY`).

## Answer for every host name

A client checks that the certificate names the host it connected to. The server's generated certificate names
`localhost`, `127.0.0.1` and `0.0.0.0` to start with, and adds every new host name it sees:

- in the Server Name Indication of a TLS handshake, so the first connection to a new name already gets a certificate
  for it;
- in the `Host` header of a request, or of an expectation's request matcher;
- in `sslSubjectAlternativeNameDomains` and `sslSubjectAlternativeNameIps`.

The code under test can keep its real address. Point the name at the server and it gets a certificate for that name
(the example check does not run this one, as it names a second host):

```sh nocheck
curl -s --resolve payments.example.com:1080:127.0.0.1 \
  --cacert <(curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem) \
  -X POST https://payments.example.com:1080/charges
```

A name the server learns only from a `Host` header arrives after the handshake: that first request fails the
client's check, and later ones pass. List such names in `sslSubjectAlternativeNameDomains` up front. Other settings
of the generated certificate:

- `sslCertificateDomainName` (default `localhost`) is its Common Name and first name.
- `preventCertificateDynamicUpdate` stops it learning names, and saves it as `Certificate.pem` and
  `PKCS8PrivateKey.pem` in `directoryToSaveDynamicSSLCertificate`.
- `maxSubjectAlternativeNames` (default `100`) caps the names it learns, so that a client inventing names cannot grow
  it without bound; past the cap the oldest learned name goes, with a warning. Configured names are never dropped.
- It is valid for `sslCertificateLeafValidityInDays` (default `397`, within the 825 days Apple platforms accept) and
  renewed well before it expires. The CA the server creates is valid for 10 years.

## Require client certificates

With **mutual TLS** (mTLS) on, every connection must present a client certificate, signed by a CA you name. To
require it on the control plane only, see [Control plane authentication](control-plane-auth.md#require-a-client-certificate).

### Make a CA and client certificates

One CA can sign both the server's certificate and the clients'. With OpenSSL:

```sh nocheck
# the CA
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Payments Test CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -keyout ca-key.pem -out ca.pem

# a client certificate for the checkout service
openssl req -newkey rsa:2048 -nodes -subj "/CN=checkout" -keyout checkout-key.pem -out checkout.csr
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=clientAuth\n' > client.ext
openssl x509 -req -in checkout.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 365 \
  -extfile client.ext -out checkout.pem
```

CFSSL or your organisation's PKI work as well; what matters is the files: the CA certificate, and each client's
certificate and PKCS#8 or PKCS#1 key. Convert a PKCS#1 key with
`openssl pkcs8 -topk8 -inform PEM -in key.pem -out key-pkcs8.pem -nocrypt` if a client needs PKCS#8.

### Start the server with mTLS

```sh nocheck
docker run --rm -p 1080:1080 -v "$PWD:/certs:ro" \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE=/certs/ca.pem \
  -e MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY=/certs/ca-key.pem \
  quay.io/oxidestack/mock-server:9.2.1
```

Here the server also signs its own certificates with your CA, so clients trust one CA for both directions. Then:

```sh nocheck
curl --cacert ca.pem --cert checkout.pem --key checkout-key.pem -X POST https://localhost:1080/charges
```

- With the certificate, the request is handled as usual; the control plane too needs the certificate now.
- Without one, or with one your CA did not sign, the TLS handshake fails, and curl reports an alert such as
  `certificate required` or `bad certificate`. The server logs the first failure from each client address as a
  warning with the probable cause, later ones at `DEBUG`.
- Over plain HTTP, the answer is `426 Upgrade Required`, with `Upgrade: TLS/1.2, HTTP/1.1`.

### Which client certificates are accepted

The server accepts client certificates signed by a CA in `tlsMutualAuthenticationCertificateChain`, and by its own CA,
except the CA that ships with the server: its private key is public, so anyone could sign a certificate with it.
The server does not start with mTLS on when it would trust that CA (no chain and no CA of its own, or that CA in the
chain), and answers `400` to a `PUT /mockserver/configuration` that would lead there, naming the fix. Any one of these
settles it:

- a CA of the server's own, `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`, as above;
- `dynamicallyCreateCertificateAuthorityCertificate=true`;
- `tlsMutualAuthenticationCertificateChain` set to the CA that signs your client certificates; with the server still
  on its shipped CA, only the chain is trusted.

For a throwaway local test only, `tlsMutualAuthenticationAllowBundledCa=true` lets mTLS trust the shipped CA. The
server then warns whenever that CA becomes trusted (at start-up, after a configuration change, each time the TLS
context is rebuilt), because any certificate anyone makes, with any name, passes, and satisfies any client
certificate matcher too. It is set at start only and applies to HTTPS and HTTP/3.

## Answer each client by its certificate

An expectation can match the certificate a client presented over mutual TLS, to answer services differently or to
check which one called. Its `clientCertificate` matcher tests the client's own certificate on:

- `subject`: the Common Name, the whole subject (`CN=checkout`), or any Subject Alternative Name (DNS, IP, email,
  URI);
- `issuer`: the issuing CA's Common Name or whole name;
- `fingerprintSha256`: colons, spaces and letter case are ignored.

Each takes a string, a regular expression, or `!` before it to negate it. A request without a client certificate never
matches a `clientCertificate` matcher, and an expectation without one matches whatever certificate is presented. The
matcher selects expectations; it does not turn mTLS on.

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

# the Python client has no field for the client certificate matcher: send the expectation as JSON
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

On a server with mTLS on, the checkout service's request gets this answer; another client's gets the one from
[Call the server over HTTPS](#call-the-server-over-https). Over a connection without a client certificate, as here,
the expectation never matches:

```bash status=201
curl -sk -X POST https://localhost:1080/charges
```

```text
{"id": "ch_1", "status": "succeeded"}
```

## Connect test code over TLS

Each client connects over HTTPS when told to, checks the server's certificate, and presents a client certificate when
the server requires one:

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

// tls = true; the CA checks the server's certificate; the options present a client certificate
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

These need the certificates and a server started with them, which is why the example check does not run them.

The Java client checks the server's certificate against the JVM's default CAs plus the CA in its
`certificateAuthorityCertificate` property; set that property, in the JVM that runs the client, to the CA of a server
that uses another one. With control plane mTLS on, it trusts only the CAs in `controlPlaneTLSMutualAuthenticationCAChain`,
which must then include the CA that signed the server's certificate. It logs which it uses, at `INFO`, on its first
request. Its WebSockets for callbacks and breakpoints check the server and present the certificate the same way. The
server's forwarding settings, such as `forwardProxyTLSX509CertificatesTrustManagerType`, do not apply to the client.

The Ruby client connects over HTTPS and checks the server with a CA, but cannot present a client certificate: use
`curl`, or a reverse proxy, where Ruby must pass mTLS.

```ruby
client = MockServer::Client.new('localhost', 1080, secure: true, ca_cert_path: 'ca.pem')
```

## Forward to services over HTTPS

When an expectation forwards, or the server proxies, to an `https://` service, the server is the TLS client. What it
trusts is `forwardProxyTLSX509CertificatesTrustManagerType`:

| Value | The server trusts | Host name checked |
| --- | --- | --- |
| `ANY` (the default) | every certificate | no |
| `JVM` | the roots of a standard Java trust store, checked by this server's own TLS library ([divergences](../divergences.md)) | yes |
| `CUSTOM` | the CAs in `forwardProxyTLSCustomTrustX509Certificates`, a PEM file | yes |

`forwardProxyTLSHostnameVerificationEnabled=false` keeps the chain check of `JVM` or `CUSTOM` but skips the host name,
for a test service whose certificate names another host. Behind a corporate TLS-inspecting proxy, use `CUSTOM` with
the proxy's CA; `JAVA_OPTS` has no effect on the server.

When the TLS connection to the service fails (an untrusted certificate, the wrong host name, a service that does not
speak TLS or closes the connection during the handshake, a handshake slower than `socketConnectionTimeoutInMillis`),
the request is answered `502 Bad Gateway`, with the reason in the body, and logged as an error:

```text
TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...
TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake
```

The second is also how some services refuse a TLS version or cipher.

### Present a client certificate to the service

When the real service requires mutual TLS, give the server a certificate to present: `forwardProxyCertificateChain`
and `forwardProxyPrivateKey` for every service, or `forwardProxyClientCertificatesByHost` per host:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.forwardProxyClientCertificatesByHost="payments.example.com=/certs/payments-chain.pem;/certs/payments-key.pem,ledger.example.com=/certs/ledger-chain.pem;/certs/ledger-key.pem"
```

A host not listed (matched without regard to case) gets the fixed pair, or, without one, the server's own generated
certificate. If a configured key or chain is not valid PEM, every forward over TLS is answered `502` with
`connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`; such a
forward is not retried and does not count towards the forward circuit breaker.

## When TLS fails

| Symptom | Cause and fix |
| --- | --- |
| The client rejects the server's certificate | It does not trust the server's CA: [Trust the server's certificate](#trust-the-servers-certificate). The server logs the failed handshake with its probable cause. |
| The first request to a new host name fails, later ones pass | The name came only in a `Host` header: list it in `sslSubjectAlternativeNameDomains`. |
| Connection reset or broken pipe | A certificate of yours has expired; the client and the server share no TLS version (`tlsProtocols`); or a TLS-inspecting proxy sits between them and the client needs its CA too. |
| A client that only speaks TLS 1.0 or 1.1 cannot connect | Set `tlsProtocols=TLSv1,TLSv1.1,TLSv1.2` and `tlsAllowInsecureProtocols=true`: both are needed. |
| `426 Upgrade Required` | mTLS is on: use `https://` and a client certificate. |
| `bad certificate` or a handshake failure with mTLS | The client certificate is not signed by a CA in the chain, has expired, or curl lacks `--cert` or `--key`. |
| The server's certificate chain is refused at start | `x509CertificatePath` was not signed by `certificateAuthorityCertificate`, or the file lacks the CA after the certificate (`cat server.pem ca.pem > server-chain.pem`), or the key is in another format: convert it to PKCS#8. |
| A Java client fails with `the trustAnchors parameter must be non-empty` | The JVM's own trust store is empty, common in slim images: install the `ca-certificates-java` package (Debian, Ubuntu) or `java-cacerts` (Alpine). |

There is no FIPS 140 mode: the server makes no FIPS claim for its cryptography.

## Reference

Each property is set as an environment variable, a `-Dmockserver.<name>=` option, or a line of the properties file
([Configuration](configuration.md)). Paths name PEM files.

| Property | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | `TLSv1.2,TLSv1.3` | TLS versions, in and out. |
| `tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | `false` | Keep TLS 1.0 and 1.1 when `tlsProtocols` lists them; otherwise they are removed. |
| `dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | `false` | Create a CA of the server's own, once. |
| `directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | `.` | Where that CA, and a fixed generated certificate, are saved. Set at start only. |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | Create the CA and load keys and certificates at start-up. |
| `certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | the shipped CA | The CA that signs the server's certificates. |
| `certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | the shipped CA's key | Its key, PKCS#8 or PKCS#1. |
| `x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | none | A fixed server certificate, the CA after it. |
| `privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | none | Its key. |
| `sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | `localhost` | Common Name and first name of the generated certificate. |
| `sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | `localhost` | Host names it always carries. |
| `sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | `127.0.0.1,0.0.0.0` | Addresses it always carries. |
| `preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | `false` | Learn no new names. |
| `maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | `100` | Names learned at most. |
| `sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | `397` | Validity of the generated certificate; `0` or less means the default. |
| `tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | `false` | Require a client certificate on every connection. |
| `tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | none | CAs that sign client certificates. In the Java client's JVM, also CAs it trusts for the server, as for a load balancer's certificate. |
| `tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | `false` | Let mTLS trust the shipped CA. Unsafe; set at start only. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | `ANY` | `ANY`, `JVM` or `CUSTOM`. |
| `forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | none | The CAs `CUSTOM` trusts. |
| `forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | `true` | Check the service's host name under `JVM` and `CUSTOM`. |
| `forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | none | The client certificate presented to services. |
| `forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | none | Its key. |
| `forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | none | `host=chain;key` entries, comma-separated. |

The control plane's own certificate settings are on [Control plane authentication](control-plane-auth.md#reference).

## Where to go next

| To | Read |
| --- | --- |
| require certificates, tokens or passwords on the control plane only | [Control plane authentication](control-plane-auth.md) |
| intercept a client's HTTPS traffic as a proxy | [Getting started proxying](proxy.md) |
| serve HTTP/3 over QUIC | [HTTP/3](http3.md) |
| mock the token endpoints of an identity provider | [OAuth2](oauth2.md) |
