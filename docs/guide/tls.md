# HTTPS and TLS

How the server handles TLS: HTTPS for mocking, proxying and the control plane, mutual TLS (client authentication),
TLS to upstream servers, the certificates it generates, and how to make clients trust them.

The server uses port unification, so every protocol (HTTP, HTTPS, SOCKS and the rest) is served on the same port.
When a request arrives over TLS (an HTTPS request), the server detects that it is encrypted.

The server supports TLS in three areas:

- **TLS for inbound connections**, for HTTPS when mocking, proxying and using the control plane (creating
  expectations, retrieving logs and the rest);
- **mTLS for inbound connections** (also called client authentication or two-way TLS), to authenticate any client
  sending HTTPS requests;
- **TLS for outbound connections** (also called forward proxy TLS), for the requests the server forwards or proxies.

![HTTPS and TLS in the server](../../site/src/assets/upstream/https_tls.png)

Most HTTP clients take these steps to make an HTTPS request:

1. establish a TCP connection to the remote server;
2. perform the TLS handshake with the remote server and [**verify the trust chain**](#ensure-the-certificates-are-trusted)
   by receiving its X.509 certificate and checking that it is signed by a known certificate authority (CA);
3. perform [**hostname validation**](#hostname-validation) by comparing the hostname (or IP address) of the remote
   server with the Subject Alternative Name (SAN) or Common Name (CN) on the X.509 certificate.

The server can mock the behaviour of several hostnames (servers) and present a valid X.509 certificate for each. It
does so by generating its X.509 certificate from an in-memory list of hostnames and IP addresses,
[described below](#hostname-validation).

Any client that calls the server over TLS must trust the server's certificate authority (trust its CA X.509
certificate); the ways to establish that trust are [described below](#ensure-the-certificates-are-trusted).

The server's TLS can be [configured](#tls-configuration):

- how the dynamic certificate is created, its hostnames ([CN](#inbound-x509-domain-name) and
  [SAN](#inbound-x509-subject-alternative-name-domains)) and its IP addresses
  ([SAN](#inbound-x509-subject-alternative-name-ips));
- the certificate authority's [X.509 certificate](#fixed-inbound-certificate-authority-x509-certificate-chain) and
  [private key](#fixed-inbound-certificate-authority-private-key) that sign every generated certificate;
- the dynamic creation of a
  [unique (local) certificate authority certificate and private key](#dynamically-create-inbound-certificate-authority-x509),
  instead of the fixed CA certificate and private key MockServer publishes in its repository;
- [mTLS](#require-inbound-mtls-client-authentication) for every TLS connection or HTTPS request to the server;
- the [trust store](#outbound-trusted-certificates-group) and the
  [client X.509 certificate](#fixed-outbound-client-x509-certificate-chain) used for forwarded and proxied requests
  to endpoints that require mTLS.

### TLS termination (no passthrough)

> [!NOTE]
> When it proxies HTTPS traffic, the server terminates TLS as a man in the middle (MITM). It decrypts incoming TLS
> connections, inspects the HTTP request for expectation matching, then re-encrypts the traffic when forwarding it to
> the upstream server. The server does **not** support TLS passthrough (forwarding encrypted traffic without
> decrypting it). This is by design: the server needs to see the request to match expectations, record requests for
> verification and apply response actions.

## Ensure the certificates are trusted

The server's CA X.509 certificate must be a valid trust root for an HTTP client to trust the certificates the server
generates. This means the CA certificate must be added to the JVM, the HTTP client or the operating system, as
appropriate.

**Quick start:** the binary and the image write the active CA certificate to `./mockserver-ca.pem` (in the server's
working directory) at startup, log its absolute path, and print a copy-paste proxy setup block with the environment
variables to set. The same is served by `GET /mockserver/proxyConfiguration`, as JSON or plain text, however the
server was started:

```bash
curl -s "http://localhost:1080/mockserver/proxyConfiguration"
```

```jsonc
{
  "caCertificatePath" : "/work/mockserver-ca.pem",
  "caCertificatePem" : "-----BEGIN CERTIFICATE-----\n...",
  "httpsProxy" : "http://localhost:1080",
  "environmentVariables" : {
    "unix" : "export HTTPS_PROXY=http://localhost:1080\nexport NODE_EXTRA_CA_CERTS=/work/mockserver-ca.pem\n...",
    "powershell" : "..."
  },
  "usingDefaultCa" : true,
  "warning" : "The default CA private key is published in the MockServer repository — only safe for isolated local development. ..."
}
```

*AI traffic inspection* gives a step-by-step guide to trusting the CA certificate.

By default the CA is the one MockServer bundles. Its certificate (in PEM format) is in
[MockServer's repository](https://github.com/mock-server/mockserver-monorepo/blob/master/mockserver/mockserver-core/src/main/resources/org/mockserver/socket/CertificateAuthorityCertificate.pem),
and in MockServer's Java artifacts on the class path at `/org/mockserver/socket/CertificateAuthorityCertificate.pem`.

### Operating system

You can add the server's CA X.509 certificate as a trusted root CA to your operating system, so that most client
applications on it (such as browsers) trust the certificates the server generates.

This is an acceptable risk only for a short period, and only with
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509) on, which
generates a local, unique CA certificate and private key saved to the directory set by
[`directoryToSaveDynamicSSLCertificate`](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key).

If `dynamicallyCreateCertificateAuthorityCertificate` is off and your operating system trusts the bundled CA, your
machine is open to man-in-the-middle attacks, because the corresponding
[private key](https://github.com/mock-server/mockserver-monorepo/blob/master/mockserver/mockserver-core/src/main/resources/org/mockserver/socket/CertificateAuthorityPrivateKey.pem)
is published in MockServer's repository. Anyone could then intercept sensitive traffic, such as to your bank.

#### Web browsers

Browsers (such as Chrome, Firefox or Edge) may not trust the certificates the server generates, because of
[Certificate Transparency](https://tools.ietf.org/html/rfc6962) and [Public Key Pinning](https://tools.ietf.org/html/rfc7469),
both of which make it hard to generate certificates dynamically that browsers trust.

Some sites work, but others (such as Google's) do not, because of certificate pinning.

A browser that relies on Certificate Transparency is unlikely to trust the server's generated certificates.

### Java via classpath

This code loads a file from the class path or from a relative file-system location (the CA certificate is on the
class path of MockServer's Java artifacts):

```java
public void doSomething() {
    String mockServerCA = loadFileFromLocation("/org/mockserver/socket/CertificateAuthorityCertificate.pem");
}

public String loadFileFromLocation(String location) {
    location = location.trim().replaceAll("\\\\", "/");

    Path path;
    if (location.toLowerCase().startsWith("file:")) {
        path = Paths.get(URI.create(location));
    } else {
        path = Paths.get(location);
    }

    if (Files.exists(path)) {
        // org.apache.commons.io.FileUtils
        return FileUtils.readFileToString(path.toFile(), "UTF-8");
    } else {
        return loadFileFromClasspath(location);
    }
}

private String loadFileFromClasspath(String location) {
    try {
        InputStream inputStream = this.getClass().getResourceAsStream(location);
        try {
            if (inputStream == null) {
                inputStream = this.getClass().getClassLoader().getResourceAsStream(location);
            }
            if (inputStream == null) {
                inputStream = ClassLoader.getSystemResourceAsStream(location);
            }
            if (inputStream != null) {
                try {
                    // org.apache.commons.io.IOUtils
                    return IOUtils.toString(inputStream, Charsets.UTF_8);
                } catch (IOException e) {
                    throw new RuntimeException("Could not read " + location + " from the classpath", e);
                }
            }
            throw new RuntimeException("Could not find " + location + " on the classpath");
        } finally {
            if (inputStream != null) {
                inputStream.close();
            }
        }
    } catch (IOException ioe) {
        throw new RuntimeException("Exception closing input stream for " + location, ioe);
    }
}
```

### Java DefaultSSLSocketFactory

Another way to make the JVM trust the server's certificates is to set its default `SSLSocketFactory`, with MockServer's
`KeyStoreFactory` (from MockServer's Java artifacts), in one line:

```java
HttpsURLConnection.setDefaultSSLSocketFactory(new KeyStoreFactory(new MockServerLogger()).sslContext().getSocketFactory());
```

This trusts the CA bundled with MockServer, the server's default CA. In a test case:

```java
import org.junit.AfterClass;
import org.junit.BeforeClass;
import org.junit.Test;
import org.mockserver.integration.ClientAndServer;
import org.mockserver.logging.MockServerLogger;
import org.mockserver.socket.PortFactory;
import org.mockserver.socket.tls.KeyStoreFactory;

import javax.net.ssl.HttpsURLConnection;

public class ExampleTestClass {

    private static ClientAndServer mockServer;

    @BeforeClass
    public static void startMockServer() {
        // ensure all connection using HTTPS will use the SSL context defined by
        // MockServer to allow dynamically generated certificates to be accepted
        HttpsURLConnection.setDefaultSSLSocketFactory(new KeyStoreFactory(new MockServerLogger()).sslContext().getSocketFactory());
        mockServer = ClientAndServer.startClientAndServer(PortFactory.findFreePort());
    }

    @AfterClass
    public static void stopMockServer() {
        mockServer.stop();
    }

    @Test
    public void shouldDoSomething() {
        // test system
    }
}
```

`ClientAndServer` here is the [Java launcher](../java-launcher.md)'s, which starts this server as a process.

### Java custom TrustStore (programmatic)

If you cannot change the JVM's default `SSLSocketFactory`, create a trust store programmatically that trusts the
server's generated certificates, and use it with one HTTP client:

```java
import org.mockserver.logging.MockServerLogger;
import org.mockserver.socket.tls.KeyStoreFactory;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.KeyStore;

KeyStoreFactory keyStoreFactory = new KeyStoreFactory(new MockServerLogger());
KeyStore trustStore = keyStoreFactory.loadOrCreateKeyStore();

TrustManagerFactory trustManagerFactory =
    TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
trustManagerFactory.init(trustStore);

SSLContext sslContext = SSLContext.getInstance("TLS");
sslContext.init(null, trustManagerFactory.getTrustManagers(), null);

HttpsURLConnection connection =
    (HttpsURLConnection) new URL("https://localhost:1080/some/path").openConnection();
connection.setSSLSocketFactory(sslContext.getSocketFactory());
```

This trusts the server's certificates for one connection without affecting the JVM's other HTTPS connections.

### Java keytool

The Java `keytool` command adds the server's CA X.509 certificate to a JVM's trusted CA certificates:

```sh
keytool -import -v -keystore /usr/lib/jvm/java-8-openjdk-amd64/jre/lib/security/cacerts -alias mockserver-ca -file CertificateAuthorityCertificate.pem -storepass changeit -trustcacerts -noprompt
```

MockServer's repository has an
[example script](https://github.com/mock-server/mockserver-monorepo/blob/master/scripts/install_ca_certificate.sh)
that does this.

## Hostname validation

The server can mock the behaviour of several hostnames (servers) and present a valid X.509 certificate for each. It
generates its X.509 certificate from an in-memory list of hostnames and IP addresses; when the list changes, a new
certificate is generated. The list grows when:

- SAN hostnames or SAN IP addresses are configured;
- an expectation is added with a `Host` header naming a hostname not seen before;
- a request arrives with a `Host` header naming a hostname not seen before;
- a TLS handshake uses Server Name Indication (SNI) with a hostname not seen before.

> [!NOTE]
> If a request arrives with a `Host` header for a hostname not seen before, that first request fails hostname
> validation, because the TLS connection was established before the `Host` header could be read; later requests with
> that hostname pass.

## mTLS examples

These examples configure the server with mutual TLS (mTLS, client authentication) using self-generated certificates.
MockServer's repository has a complete
[Docker Compose example](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/docker-compose/docker_compose_with_mtls);
it runs this server once its image is swapped for `quay.io/oxidestack/mock-server`.

### Step 1: generate certificates

This example uses one CA to sign both the server and the client certificates. In production, server and client
certificates may be issued by separate trusted CAs. The three sets are:

- **CA certificate and key**: the root of trust; both the server and its clients must trust this CA;
- **server certificate and key**: used by the server to identify itself to clients;
- **client certificate and key**: used by clients (curl, HTTP libraries) to authenticate to the server.

The server accepts private keys in both **PKCS#8** (`-----BEGIN PRIVATE KEY-----`) and **PKCS#1 RSA**
(`-----BEGIN RSA PRIVATE KEY-----`) PEM format. The examples below use PKCS#8 for consistency. To convert a PKCS#1 key
to PKCS#8:

```sh
openssl pkcs8 -topk8 -inform PEM -in private_key_PKCS_1.pem -out private_key_PKCS_8.pem -nocrypt
```

#### Using OpenSSL (recommended)

```bash
#!/usr/bin/env bash
set -euo pipefail

DAYS=3650
KEY_SIZE=2048

# 1. Generate Certificate Authority (CA)
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:${KEY_SIZE} -out ca-key.pem
openssl req -new -x509 -key ca-key.pem -out ca.pem -days ${DAYS} \
    -subj "/C=UK/ST=England/L=London/O=MockServer/CN=MockServer CA"

# 2. Generate server certificate signed by CA
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:${KEY_SIZE} -out server-key-pkcs8.pem
openssl req -new -key server-key-pkcs8.pem -out server.csr \
    -subj "/C=UK/ST=England/L=London/O=MockServer/CN=localhost"

cat > server-ext.cnf <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,DNS:mockserver,DNS:host.docker.internal,IP:127.0.0.1,IP:0.0.0.0
EOF

openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial \
    -out server-cert.pem -days ${DAYS} -extfile server-ext.cnf

# Create certificate chain (leaf + CA)
cat server-cert.pem ca.pem > server-cert-chain.pem

# 3. Generate client certificate signed by CA
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:${KEY_SIZE} -out client-key-pkcs8.pem
openssl req -new -key client-key-pkcs8.pem -out client.csr \
    -subj "/C=UK/ST=England/L=London/O=MockServer/CN=MockServer Client"

cat > client-ext.cnf <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
EOF

openssl x509 -req -in client.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial \
    -out client-cert.pem -days ${DAYS} -extfile client-ext.cnf

cat client-cert.pem ca.pem > client-cert-chain.pem

# Clean up CSR and temp files
rm -f server.csr server-ext.cnf client.csr client-ext.cnf ca.srl
```

#### Using CFSSL (alternative)

[CFSSL](https://github.com/cloudflare/cfssl) is Cloudflare's PKI toolkit. Install it with `brew install cfssl`.

```bash
#!/usr/bin/env bash
set -euo pipefail

# 1. Generate CA
cat > ca-csr.json <<EOF
{
  "key": { "algo": "rsa", "size": 2048 },
  "names": [{ "C": "UK", "L": "London", "O": "MockServer", "CN": "MockServer CA" }]
}
EOF
cfssl genkey -initca ca-csr.json | cfssljson -bare ca
rm -f ca.csr

# 2. Create signing config with explicit profiles and expiry
cat > cfssl-config.json <<EOF
{
  "signing": {
    "default": { "expiry": "87600h" },
    "profiles": {
      "server": {
        "expiry": "87600h",
        "usages": ["signing", "key encipherment", "server auth"]
      },
      "client": {
        "expiry": "87600h",
        "usages": ["signing", "key encipherment", "client auth"]
      }
    }
  }
}
EOF

# 3. Generate server certificate
cat > server-csr.json <<EOF
{
  "CN": "localhost",
  "hosts": ["localhost", "mockserver", "host.docker.internal", "127.0.0.1", "0.0.0.0"],
  "key": { "algo": "rsa", "size": 2048 },
  "names": [{ "C": "UK", "L": "London", "O": "MockServer" }]
}
EOF
cfssl gencert -ca ca.pem -ca-key ca-key.pem -config cfssl-config.json -profile server \
    server-csr.json | cfssljson -bare server
rm -f server.csr
openssl pkcs8 -topk8 -inform PEM -in server-key.pem -out server-key-pkcs8.pem -nocrypt
mv server.pem server-cert.pem
cat server-cert.pem ca.pem > server-cert-chain.pem

# 4. Generate client certificate
cat > client-csr.json <<EOF
{
  "CN": "MockServer Client",
  "key": { "algo": "rsa", "size": 2048 },
  "names": [{ "C": "UK", "L": "London", "O": "MockServer" }]
}
EOF
cfssl gencert -ca ca.pem -ca-key ca-key.pem -config cfssl-config.json -profile client \
    client-csr.json | cfssljson -bare client
rm -f client.csr
openssl pkcs8 -topk8 -inform PEM -in client-key.pem -out client-key-pkcs8.pem -nocrypt
mv client.pem client-cert.pem
cat client-cert.pem ca.pem > client-cert-chain.pem

# Clean up
rm -f ca-csr.json cfssl-config.json server-csr.json client-csr.json server-key.pem client-key.pem
```

Both produce the same files:

| File | Purpose |
| --- | --- |
| `ca-key.pem`, `ca.pem` | CA private key and certificate (root of trust) |
| `server-key-pkcs8.pem`, `server-cert.pem` | Server private key (PKCS#8) and certificate |
| `server-cert-chain.pem` | Server certificate chain (leaf + CA) |
| `client-key-pkcs8.pem`, `client-cert.pem` | Client private key (PKCS#8) and certificate |
| `client-cert-chain.pem` | Client certificate chain (leaf + CA) |

### Step 2: data-plane mTLS (client authentication for all requests)

Data-plane mTLS requires every HTTPS client to present a valid certificate. A plain HTTP request is answered
**426 Upgrade Required**. This is the most common mTLS set-up.

#### Which client certificates are accepted

The server accepts client certificates signed by a CA in `tlsMutualAuthenticationCertificateChain`, and by its own CA,
**except** the default CA bundled with MockServer. That CA's private key is published, so anyone could use it to
create a client certificate. The server therefore refuses to start with mTLS on if it would trust the bundled CA:

- mTLS is on, no chain is set, and the server uses its default CA; or
- the chain contains the bundled CA.

A `PUT /mockserver/configuration` that would do the same is refused with **400**; the error message names the fix. Use
one of these:

- give the server its own CA with `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`, as in the
  example below;
- set `dynamicallyCreateCertificateAuthorityCertificate=true`, so the server creates its own CA (in a test that
  starts the server and its client from the same JVM, such as `ClientAndServer` or the JUnit rule, the client then
  presents a certificate signed by that CA);
- set `tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates. If the server still
  uses its default CA, only the chain is trusted.

For a throwaway local test only, `tlsMutualAuthenticationAllowBundledCa=true` lets mTLS trust the bundled CA again.
While it is set, a warning is logged whenever the bundled CA becomes trusted (at startup, when a configuration change
makes it trusted, and each time the TLS context is rebuilt to trust it), because anyone can then create a client
certificate the server accepts, with any name, which also satisfies any client-certificate condition in your
expectations. It can only be set at startup. This applies to HTTPS and HTTP/3.

#### Docker Compose configuration

```yaml
version: "2.4"
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
      MOCKSERVER_SERVER_PORT: 1080
      # Enable mTLS — require client certificates for all TLS connections
      MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED: "true"
      # CA certificate used to verify client certificates
      MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN: /certs/ca.pem
      # Custom CA for signing MockServer's own server certificate
      MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY: /certs/ca-key.pem
      MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE: /certs/ca.pem
      # Custom server certificate and key (signed by the CA above)
      MOCKSERVER_TLS_PRIVATE_KEY_PATH: /certs/server-key-pkcs8.pem
      MOCKSERVER_TLS_X509_CERTIFICATE_PATH: /certs/server-cert-chain.pem
      # Validate TLS configuration at startup
      MOCKSERVER_PROACTIVELY_INITIALISE_TLS: "true"
      # Load expectations from file
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/expectationInitialiser.json
    volumes:
      - ./certs:/certs:ro
      - ./config:/config:ro
```

#### Testing with curl

These need the certificates above and a server started with them, so the example check does not run them.

A successful mTLS request (the client presents its certificate):

```sh nocheck
curl --cacert certs/ca.pem \
     --cert certs/client-cert.pem \
     --key certs/client-key-pkcs8.pem \
     https://localhost:1080/hello
```

A failed request without a client certificate (the TLS handshake fails):

```sh nocheck
curl --cacert certs/ca.pem https://localhost:1080/hello
# Error varies by TLS backend, e.g.: alert bad certificate / certificate required / handshake failure
```

A failed request over HTTP (answered 426 Upgrade Required):

```sh nocheck
curl http://localhost:1080/hello
# 426 Upgrade Required
```

#### Creating expectations with curl over mTLS

With data-plane mTLS on, creating expectations through the REST API also needs mTLS:

```sh nocheck
curl --cacert certs/ca.pem \
     --cert certs/client-cert.pem \
     --key certs/client-key-pkcs8.pem \
     -X PUT https://localhost:1080/mockserver/expectation \
     -H "Content-Type: application/json" \
     -d '[{
       "httpRequest": { "method": "GET", "path": "/api/users" },
       "httpResponse": {
         "statusCode": 200,
         "headers": { "Content-Type": ["application/json"] },
         "body": "[{\"id\": 1, \"name\": \"Alice\"}]"
       }
     }]'
```

### Control-plane mTLS (securing the management API only)

Control-plane mTLS secures only the server's management API (expectations, verification, reset and the rest) and
leaves the data plane reachable without client certificates. Use it to protect who can configure the server without
requiring mTLS for all test traffic.

#### Docker Compose configuration

```yaml
version: "2.4"
services:
  mockserver:
    image: quay.io/oxidestack/mock-server:9.2.0-rc.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_LOG_LEVEL: INFO
      MOCKSERVER_SERVER_PORT: 1080
      # Control-plane mTLS — only management API requires client certificates
      MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED: "true"
      MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN: /certs/ca.pem
      # Custom CA for signing MockServer's server certificate
      MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY: /certs/ca-key.pem
      MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE: /certs/ca.pem
      # Custom server certificate and key
      MOCKSERVER_TLS_PRIVATE_KEY_PATH: /certs/server-key-pkcs8.pem
      MOCKSERVER_TLS_X509_CERTIFICATE_PATH: /certs/server-cert-chain.pem
      MOCKSERVER_PROACTIVELY_INITIALISE_TLS: "true"
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/expectationInitialiser.json
    volumes:
      - ./certs:/certs:ro
      - ./config:/config:ro
```

#### Testing with curl

Data-plane requests work without client certificates:

```sh nocheck
# This works — data plane does not require mTLS
curl --cacert certs/ca.pem https://localhost:1080/hello
```

The management API requires client certificates:

```sh nocheck
# This fails — control plane requires mTLS
curl --cacert certs/ca.pem \
     -X PUT https://localhost:1080/mockserver/expectation \
     -H "Content-Type: application/json" \
     -d '[{"httpRequest": {"path": "/test"}, "httpResponse": {"body": "ok"}}]'
# 401 Unauthorized

# This works — client certificate provided
curl --cacert certs/ca.pem \
     --cert certs/client-cert.pem \
     --key certs/client-key-pkcs8.pem \
     -X PUT https://localhost:1080/mockserver/expectation \
     -H "Content-Type: application/json" \
     -d '[{"httpRequest": {"path": "/test"}, "httpResponse": {"body": "ok"}}]'
```

The refused request's body names the reason:
`Unauthorized for control plane - control plane request failed authentication no client certificates found`.

The server accepts only client certificates signed by a CA in `controlPlaneTLSMutualAuthenticationCAChain`, directly or
through intermediate CA certificates the client sends after its own. Only the client's own certificate is checked: it
must not be a CA or self-signed certificate, and other certificates the client sends are never trusted on their own
(MockServer 5.13.0 to 9.1.0 wrongly accepted a client that sent the CA certificate after an untrusted certificate; see
[Control plane mTLS authentication](control-plane-auth.md#control-plane-mtls-authentication)). **Changed in MockServer
9.2.0:** earlier versions also accepted client certificates signed by MockServer's own CA certificate. If your
control-plane client certificates are signed by the server's CA, add that CA to the chain; if it is the CA bundled with
MockServer, whose private key is published, sign them with your own CA instead. With no chain set, the server accepts
client certificates signed by its own CA certificate, unless that is the bundled CA, in which case it refuses to start:
set the chain, or give the server its own CA with `mockserver.certificateAuthorityCertificate` and
`mockserver.certificateAuthorityPrivateKey`.

### Which certificates the Java client trusts

When MockServer's Java client (`MockServerClient`) connects over TLS (`withSecure(true)`), it checks the server's
certificate against the JVM's default trusted certificate authorities plus the CA certificate in
`mockserver.certificateAuthorityCertificate`. To connect to a server that uses a different CA, set
`mockserver.certificateAuthorityCertificate` to that CA's PEM file in the JVM running the client. With control-plane
mTLS (below) the client trusts only the CAs in `controlPlaneTLSMutualAuthenticationCAChain`, so that chain must include
the CA that signed the server's certificate.

**Changed in MockServer 9.2.0:** earlier client versions also trusted the CA certificate in
`mockserver.certificateAuthorityCertificate` when `controlPlaneTLSMutualAuthenticationCAChain` was set. If the server's
certificate is signed by the server's CA (the default) and you use control-plane mTLS, add the server's CA certificate
to the chain the client uses, or the client fails the TLS handshake. If the server is started from the same JVM and
reads the same property (`ClientAndServer`, the JUnit rule or extension, through the
[Java launcher](../java-launcher.md)), that chain must not include the CA bundled with MockServer, because the server
refuses to trust it for client certificates: give the server its own CA with `mockserver.certificateAuthorityCertificate`
and `mockserver.certificateAuthorityPrivateKey`, and put that CA in the chain.

The client logs this at INFO the first time it sends a request. Server forwarding settings, such as
`mockserver.forwardProxyTLSX509CertificatesTrustManagerType`, do not affect the client.

The WebSocket connections the client opens for callbacks and breakpoints check the server's certificate the same way
and, with control-plane mTLS, present the same client certificate.

### Java client with mTLS

With control-plane mTLS, configure the client's certificate paths.

#### Configure a client to connect with control-plane mTLS

<!-- tabs -->

**Java**

```java
import org.mockserver.client.MockServerClient;
import org.mockserver.configuration.ConfigurationProperties;

// Enable control-plane mTLS on the client side
ConfigurationProperties.controlPlaneTLSMutualAuthenticationRequired(true);
// Client certificate and key for authenticating to MockServer
ConfigurationProperties.controlPlanePrivateKeyPath("/path/to/client-key-pkcs8.pem");
ConfigurationProperties.controlPlaneX509CertificatePath("/path/to/client-cert-chain.pem");
// the only CAs trusted for MockServer's server certificate: include the CA that signed it
ConfigurationProperties.controlPlaneTLSMutualAuthenticationCAChain("/path/to/ca.pem");

// Connect over HTTPS
MockServerClient client = new MockServerClient("localhost", 1080)
    .withSecure(true);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;

// tls = true connects over HTTPS; the CA verifies MockServer's server
// certificate; clientCert/clientKey are presented for mutual TLS
var client = mockServerClient("localhost", 1080, undefined, true, "/path/to/ca.pem", {
    clientCertPemFilePath: "/path/to/client-cert-chain.pem",
    clientKeyPemFilePath: "/path/to/client-key-pkcs8.pem"
});
```

**Python**

```python
from mockserver import MockServerClient

client = MockServerClient(
    "localhost",
    1080,
    secure=True,                                       # connect over HTTPS
    ca_cert_path="/path/to/ca.pem",                    # verify MockServer's server certificate
    client_cert_path="/path/to/client-cert-chain.pem", # present client certificate for mutual TLS
    client_key_path="/path/to/client-key-pkcs8.pem",
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080,
    mockserver.WithTLS(),                              // connect over HTTPS
    mockserver.WithCACertPEMPath("/path/to/ca.pem"),   // verify MockServer's server certificate
    mockserver.WithClientCertPEM(                      // present client certificate for mutual TLS
        "/path/to/client-cert-chain.pem",
        "/path/to/client-key-pkcs8.pem",
    ),
)
```

**.NET**

```csharp
using MockServer.Client;

// WithCaCertificate / WithClientCertificate both imply Secure() (HTTPS)
using var client = new MockServerClientBuilder("localhost", 1080)
    .WithCaCertificate("/path/to/ca.pem")              // verify MockServer's server certificate
    .WithClientCertificate(                            // present client certificate for mutual TLS
        "/path/to/client-cert-chain.pem",
        "/path/to/client-key-pkcs8.pem")
    .Build();
```

**Rust**

```rust
use mockserver_client::ClientBuilder;

let client = ClientBuilder::new("localhost", 1080)
    .secure(true)                                          // connect over HTTPS
    .ca_cert_pem_path("/path/to/ca.pem")                   // verify MockServer's server certificate
    .client_cert_pem(                                      // present client certificate for mutual TLS
        "/path/to/client-cert-chain.pem",
        "/path/to/client-key-pkcs8.pem",
    )
    .build()
    .unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;

// the fourth constructor argument (secure = true) connects over HTTPS
$client = (new MockServerClient('localhost', 1080, '', true))
    ->withCaCertificate('/path/to/ca.pem')                 // verify MockServer's server certificate
    ->withClientCertificate(                                // present client certificate for mutual TLS
        '/path/to/client-cert-chain.pem',
        '/path/to/client-key-pkcs8.pem'
    );
```

**REST API**

```sh nocheck
# present the client certificate (--cert/--key) and trust the CA (--cacert)
curl --cacert /path/to/ca.pem \
     --cert /path/to/client-cert-chain.pem \
     --key /path/to/client-key-pkcs8.pem \
     -X PUT https://localhost:1080/mockserver/expectation \
     -H "Content-Type: application/json" \
     -d '[{"httpRequest": {"path": "/test"}, "httpResponse": {"body": "ok"}}]'
```

This needs the certificates and a server started with them, so the example check does not run it.

<!-- /tabs -->

The Ruby client can connect over HTTPS with CA verification
(`MockServer::Client.new('localhost', 1080, secure: true, ca_cert_path: '/path/to/ca.pem')`), but cannot present a
client certificate for control-plane mutual TLS: use the `curl` form above (or a reverse proxy) when Ruby must
authenticate to an mTLS-protected control plane.

### Matching expectations on the client certificate

When a request arrives over mutual TLS, an expectation can match on the client certificate it presented: to answer
each client differently, or to check that a specific client authenticated. Add a `clientCertificate` matcher to the
request. It matches the **leaf certificate** (the client's own) on any combination of:

- **subject**: the certificate's Common Name (CN), its full subject Distinguished Name, or any Subject Alternative
  Name (DNS, IP, email or URI);
- **issuer**: the issuing CA's Common Name (CN) or its full issuer Distinguished Name;
- **fingerprintSha256**: the certificate's SHA-256 fingerprint (colons, whitespace and letter case are ignored, so
  `AB:CD:…` and `abcd…` are the same).

Each value supports the usual matching options: a plain string, a regular expression, or a negated (`"!…"`) value. A
request that presents no client certificate never matches a `clientCertificate` criterion, and an expectation without
a `clientCertificate` matcher matches whatever certificate is presented. This is matching only: it does not turn on
or replace mTLS authentication (configured with `tlsMutualAuthenticationRequired`).

#### Match on the presented client certificate

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/orders")
            .withClientCertificate(
                new ClientCertificate()
                    .withSubject("my-service.example.com")
                    .withIssuer(".*Acme Internal CA.*")
                    .withFingerprintSha256("AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89")
            )
    )
    .respond(
        response()
            .withStatusCode(200)
            .withBody("authenticated client matched")
    );
```

The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/orders",
        "clientCertificate": {
            "subject": "my-service.example.com",
            "issuer": ".*Acme Internal CA.*",
            "fingerprintSha256": "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
        }
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "authenticated client matched"
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
import json
import urllib.request

# the clientCertificate matcher has no typed setter in the Python client;
# submit the raw expectation JSON via the REST API
payload = [{
    "httpRequest": {
        "path": "/orders",
        "clientCertificate": {
            "subject": "my-service.example.com",
            "issuer": ".*Acme Internal CA.*",
            "fingerprintSha256": "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
        }
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "authenticated client matched"
    }
}]

req = urllib.request.Request(
    "http://localhost:1080/mockserver/expectation",
    data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="PUT",
)
urllib.request.urlopen(req)
```

**Ruby**

```ruby
require 'net/http'
require 'json'

# the clientCertificate matcher has no typed setter in the Ruby client;
# submit the raw expectation JSON via the REST API
payload = [{
  'httpRequest' => {
    'path' => '/orders',
    'clientCertificate' => {
      'subject' => 'my-service.example.com',
      'issuer' => '.*Acme Internal CA.*',
      'fingerprintSha256' => 'AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89'
    }
  },
  'httpResponse' => {
    'statusCode' => 200,
    'body' => 'authenticated client matched'
  }
}]

uri = URI('http://localhost:1080/mockserver/expectation')
request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')
request.body = JSON.generate(payload)
Net::HTTP.new(uri.host, uri.port).request(request)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    // the clientCertificate matcher has no typed setter in the Go client;
    // submit the raw expectation JSON via the REST API
    body := []byte(`[{
    "httpRequest": {
        "path": "/orders",
        "clientCertificate": {
            "subject": "my-service.example.com",
            "issuer": ".*Acme Internal CA.*",
            "fingerprintSha256": "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
        }
    },
    "httpResponse": {
        "statusCode": 200,
        "body": "authenticated client matched"
    }
}]`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    new HttpRequest
    {
        Path = "/orders",
        ClientCertificate = new ClientCertificate
        {
            Subject = "my-service.example.com",
            Issuer = ".*Acme Internal CA.*",
            FingerprintSha256 = "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
        }
    }
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithBody("authenticated client matched")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};
use serde_json::json;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();

// clientCertificate has no dedicated builder method; set it via the
// forward-compatible `extra` catch-all, which is flattened into httpRequest
let mut request = HttpRequest::new().path("/orders");
request.extra.insert(
    "clientCertificate".to_string(),
    json!({
        "subject": "my-service.example.com",
        "issuer": ".*Acme Internal CA.*",
        "fingerprintSha256": "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
    }),
);

client
    .when(request)
    .respond(HttpResponse::new().status_code(200).body("authenticated client matched"))
    .unwrap();
```

**PHP**

```php
// the clientCertificate matcher has no typed setter in the PHP client;
// submit the raw expectation JSON via the REST API
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => [
            'path' => '/orders',
            'clientCertificate' => [
                'subject' => 'my-service.example.com',
                'issuer' => '.*Acme Internal CA.*',
                'fingerprintSha256' => 'AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89',
            ],
        ],
        'httpResponse' => [
            'statusCode' => 200,
            'body' => 'authenticated client matched',
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest" : {
    "path" : "/orders",
    "clientCertificate" : {
      "subject" : "my-service.example.com",
      "issuer" : ".*Acme Internal CA.*",
      "fingerprintSha256" : "AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89"
    }
  },
  "httpResponse" : {
    "statusCode" : 200,
    "body" : "authenticated client matched"
  }
}'
```

<!-- /tabs -->

The [API reference](api.md) has the full JSON of an expectation.

## BouncyCastle FIPS support

> [!WARNING]
> **Not in this server.** MockServer runs with BouncyCastle FIPS (`bc-fips`) in place of the standard BouncyCastle
> provider when you swap the dependency on its class path, for environments that require FIPS 140-2 validated
> cryptographic modules. This server is a native binary with no JVM security providers, so there is no provider to
> swap, and it makes no FIPS 140 claim. Where FIPS-validated cryptography is required, run MockServer itself.

## TLS troubleshooting

Common TLS issues and their solutions.

### SSL context initialization failure

On MockServer, an error like `javax.net.ssl.SSLException: java.lang.RuntimeException: Unexpected error:
java.security.InvalidAlgorithmParameterException: the trustAnchors parameter must be non-empty` means the JVM's trust
store is empty or misconfigured, which is common in minimal Docker images or on Linux systems without the CA
certificates package. The server itself has no JVM trust store, so it does not fail this way; a Java client or test of
yours can, and the fix is the same:

```sh
# Debian/Ubuntu
apt-get install -y ca-certificates-java
update-ca-certificates -f

# Alpine
apk add --no-cache ca-certificates java-cacerts
```

### Certificate not trusted

If your HTTP client rejects the server's certificate, make sure it trusts the server's CA certificate. See
[Ensure the certificates are trusted](#ensure-the-certificates-are-trusted) above for the approaches (the operating
system's trust store, `keytool`, a programmatic `SSLContext`).

The server logs a client's failed TLS handshake as a warning, over HTTPS and over HTTP/3, with the client's address,
the reason the handshake failed and its probable cause, for example that the client does not trust the server's
certificate authority. It warns once for each client address; later failed handshakes from the same address are
logged at DEBUG, so a client that keeps retrying does not fill the log. To see every failure, set `logLevel` to
`DEBUG`.

### First request fails with a new hostname

When the server receives a request with a `Host` header for a hostname it has not seen before, the first request may
fail TLS hostname validation, because the TLS handshake completes before the server can read the `Host` header and
regenerate its certificate. Later requests with that hostname succeed. To avoid this, configure the expected hostnames
in advance with [`sslSubjectAlternativeNameDomains`](#inbound-x509-subject-alternative-name-domains).

### Connection reset or broken pipe

If TLS connections fail with "Connection reset" or "Broken pipe", common causes are:

- **Expired test certificates:** the dynamically generated certificate authority is valid for 10 years, and the server
  (leaf) certificate it issues is valid for 397 days by default (short enough for Apple platforms, which reject TLS
  server certificates valid for more than 825 days). The server regenerates its certificate well before it expires,
  so a long-running server never serves an expired certificate. For a long-lived certificate, set
  [`sslCertificateLeafValidityInDays`](#inbound-x509-certificate-validity-days) to a larger value such as 3650. If you
  supply your own CA certificates for testing, make sure they have not expired.
- **Protocol mismatch:** make sure the client and the server agree on a TLS version. The server enables TLSv1.2 and
  TLSv1.3 by default (see [`tlsProtocols`](#tls-protocol-versions)); TLSv1 and TLSv1.1 are honoured only with
  [`tlsAllowInsecureProtocols`](#allow-insecure-tls-protocols) set to `true`. Use `tlsProtocols` to adjust the
  supported versions.
- **Corporate TLS inspection proxies:** if your network uses a TLS inspection proxy, the clients that call the server
  may need the proxy's CA certificate in their trust store (for a Java client, `-Djavax.net.ssl.trustStore` pointing
  at a trust store that holds both the proxy's CA and the server's CA). For the server's own outbound connections, use
  [`forwardProxyTLSX509CertificatesTrustManagerType=CUSTOM`](#outbound-trusted-certificates-group) with the proxy's CA
  in [`forwardProxyTLSCustomTrustX509Certificates`](#fixed-outbound-x509-certificate-trust-chain); `JAVA_OPTS` has no
  effect on this server.

### Certificate chain is not valid (mTLS)

If the server reports `java.security.KeyStoreException: Certificate chain is not valid`, the server certificate is not
signed by the configured certificate authority. This commonly happens when:

- **The server certificate and the CA do not match:** the certificate in `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` was not
  signed by the CA in `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE`. Regenerate the server certificate with the
  same CA.
- **The certificate chain is missing:** the certificate file must hold the full chain (the leaf certificate followed
  by the CA certificate). Create it with `cat server-cert.pem ca.pem > server-cert-chain.pem`.
- **The key format is wrong:** use a PKCS#8 key (beginning `-----BEGIN PRIVATE KEY-----`). A PKCS#1 key (beginning
  `-----BEGIN RSA PRIVATE KEY-----`) can be converted:

  ```sh
  openssl pkcs8 -topk8 -inform PEM -in key-pkcs1.pem -out key-pkcs8.pem -nocrypt
  ```

### 426 Upgrade Required (mTLS)

With `tlsMutualAuthenticationRequired` on, the server requires every connection to use TLS. A plain HTTP request is
answered **426 Upgrade Required**, to say that the client must use HTTPS with a client certificate. Change the request
URL from `http://` to `https://` and provide a client certificate.

### Bad certificate or handshake failure (mTLS)

If curl reports `sslv3 alert bad certificate` or `SSL_ERROR_HANDSHAKE_FAILURE_ALERT`, the server rejected the client
certificate. Check that:

- the client certificate was signed by the CA configured in `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`,
  or by the server's own CA if that is not the bundled default CA (see
  [which client certificates are accepted](#which-client-certificates-are-accepted));
- the client certificate has not expired;
- you pass both `--cert` and `--key` to curl.

## TLS configuration

Every property below can be set as a system property (`-Dmockserver.<name>=...` on the server's command line), an
environment variable, or in the properties file ([Configuration](configuration.md)). Where a property names a file,
give a file-system path.

This diagram shows where each TLS and mTLS setting is used:

![Where the TLS settings are used](../../site/src/assets/upstream/https_tls_configuration.png)

### Inbound TLS (for received requests)

#### Dynamic inbound certificate authority X.509 and private key

##### Dynamically create inbound certificate authority X.509

Turn on dynamic creation of the certificate authority's X.509 certificate and private key.

Turn this on to make trusting the server's certificate authority safer: a local, unique CA is used instead of the
public one in MockServer's repository.

The PEM files are created and saved in the directory set by
[`directoryToSaveDynamicSSLCertificate`](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key).

A CA certificate and private key are created only if the files that would hold them are not already there, so a server
restarted several times with the same `directoryToSaveDynamicSSLCertificate` creates them once.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.dynamicallyCreateCertificateAuthorityCertificate(boolean enable)`
- System property: `-Dmockserver.dynamicallyCreateCertificateAuthorityCertificate=...`
- Environment variable: `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=...`
- Property file: `mockserver.dynamicallyCreateCertificateAuthorityCertificate=...`
- Example: `-Dmockserver.dynamicallyCreateCertificateAuthorityCertificate="true"`

##### Directory to save dynamic inbound certificate authority X.509 and private key

The directory where the dynamically generated CA certificate and private key are saved. It is used only when the
server is configured to create a dynamic CA with
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509). By
default they are written to the server's working directory (`.`).

This setting is startup-only: set it before the server starts. A `PUT /mockserver/configuration` cannot change it (a
different value is ignored and a warning is logged), so a caller of the control plane cannot redirect where the server
writes files.

- Type: `string`, default `.` (the working directory)
- Java code: `ConfigurationProperties.directoryToSaveDynamicSSLCertificate(String directoryToSaveDynamicSSLCertificate)`
- System property: `-Dmockserver.directoryToSaveDynamicSSLCertificate=...`
- Environment variable: `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=...`
- Property file: `mockserver.directoryToSaveDynamicSSLCertificate=...`
- Example: `-Dmockserver.directoryToSaveDynamicSSLCertificate="/some/existing/path"`

##### Proactively initialise TLS during start-up

Initialise TLS at start, so that with
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509) on the
CA certificate and private key are created during start-up, not when the first TLS connection arrives.

It also loads any configured private key and X.509 certificate during start-up rather than at the first TLS
connection, to give immediate feedback on TLS configuration errors.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.proactivelyInitialiseTLS(boolean enable)`
- System property: `-Dmockserver.proactivelyInitialiseTLS=...`
- Environment variable: `MOCKSERVER_PROACTIVELY_INITIALISE_TLS=...`
- Property file: `mockserver.proactivelyInitialiseTLS=...`
- Example: `-Dmockserver.proactivelyInitialiseTLS="true"`

#### TLS protocol versions

##### TLS protocol versions

A comma-separated list of the TLS versions to enable, for both inbound and outbound connections.

The default is `TLSv1.2,TLSv1.3`. TLSv1 and TLSv1.1 are deprecated by RFC 8996 (they are vulnerable to the BEAST and
POODLE attacks) and are **not enabled by default**.

A client that can only negotiate TLSv1 or TLSv1.1 cannot complete a handshake. If you need the legacy versions for an
old client, set `tlsProtocols` to `TLSv1,TLSv1.1,TLSv1.2` **and** set
[`tlsAllowInsecureProtocols`](#allow-insecure-tls-protocols) to `true`; both are needed, because the insecure-protocol
filter removes TLSv1 and TLSv1.1 unless they are explicitly allowed.

- Type: `string`, default `TLSv1.2,TLSv1.3`
- Java code: `ConfigurationProperties.tlsProtocols("TLSv1.2,TLSv1.3")`
- System property: `-Dmockserver.tlsProtocols=...`
- Environment variable: `MOCKSERVER_TLS_PROTOCOLS=...`
- Property file: `mockserver.tlsProtocols=...`
- Example (TLS 1.2 and 1.3 only): `-Dmockserver.tlsProtocols="TLSv1.2,TLSv1.3"`
- Example (Docker environment variable): `MOCKSERVER_TLS_PROTOCOLS="TLSv1.2,TLSv1.3"`

##### Allow insecure TLS protocols

Whether to honour deprecated TLSv1 and TLSv1.1 entries in [`tlsProtocols`](#tls-protocol-versions).

The default is `false`: TLSv1 and TLSv1.1 entries in `tlsProtocols` are removed before the TLS context is built. Set
this to `true` only if a legacy client cannot negotiate TLSv1.2 or TLSv1.3, together with adding the versions back to
`tlsProtocols`.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.tlsAllowInsecureProtocols(boolean allow)`
- System property: `-Dmockserver.tlsAllowInsecureProtocols=...`
- Environment variable: `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS=...`
- Property file: `mockserver.tlsAllowInsecureProtocols=...`
- Example: `-Dmockserver.tlsAllowInsecureProtocols="true"`

#### Dynamic inbound private key and X.509

##### Prevent dynamic inbound X.509 update

The server updates the Subject Alternative Name (SAN) values of its TLS certificate with the domain names and IP
addresses of request `Host` headers and of `Host` headers in expectations. This setting turns that off and uses only
the SAN values in [`sslSubjectAlternativeNameDomains`](#inbound-x509-subject-alternative-name-domains) and
[`sslSubjectAlternativeNameIps`](#inbound-x509-subject-alternative-name-ips).

With it on, the generated X.509 certificate and private key are saved to
[`directoryToSaveDynamicSSLCertificate`](#directory-to-save-dynamic-inbound-certificate-authority-x509-and-private-key)
as `Certificate.pem` and `PKCS8PrivateKey.pem`.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.preventCertificateDynamicUpdate(boolean prevent)`
- System property: `-Dmockserver.preventCertificateDynamicUpdate=...`
- Environment variable: `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE=...`
- Property file: `mockserver.preventCertificateDynamicUpdate=...`
- Example: `-Dmockserver.preventCertificateDynamicUpdate="true"`

##### Inbound X.509 domain name

The Common Name (CN) on the generated inbound TLS certificate the server presents to clients. It is also added as the
first Subject Alternative Name (SAN), alongside any set with
[`sslSubjectAlternativeNameDomains`](#inbound-x509-subject-alternative-name-domains). Change it if your clients connect
with a hostname other than `localhost` (a Docker Compose service name or an internal DNS name) and you want that name
on the certificate without relying on dynamic SAN discovery alone.

- Type: `string`, default `localhost`
- Java code: `ConfigurationProperties.sslCertificateDomainName(String domainName)`
- System property: `-Dmockserver.sslCertificateDomainName=...`
- Environment variable: `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME=...`
- Property file: `mockserver.sslCertificateDomainName=...`
- Example: `-Dmockserver.sslCertificateDomainName="localhost"`

##### Inbound X.509 subject alternative name domains

The Subject Alternative Name (SAN) domain names of the generated TLS certificate, as a comma-separated list.

- Type: `string`, default `localhost`
- Java code: `ConfigurationProperties.sslSubjectAlternativeNameDomains(Set<String> sslSubjectAlternativeNameDomains)`;
  on a `Configuration` instance (per server, for example through `ClientAndServer.startClientAndServer(Configuration)`),
  `configuration.addSslSubjectAlternativeNameDomains(String... additionalSubjectAlternativeNameDomains)` or
  `configuration.clearSslSubjectAlternativeNameDomains()` add or clear domains instead of replacing the whole set
- System property: `-Dmockserver.sslSubjectAlternativeNameDomains=...`
- Environment variable: `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS=...`
- Property file: `mockserver.sslSubjectAlternativeNameDomains=...`
- Example: `-Dmockserver.sslSubjectAlternativeNameDomains="localhost,www.foo.bar"`

##### Inbound X.509 subject alternative name IPs

The Subject Alternative Name (SAN) IP addresses of the generated TLS certificate, as a comma-separated list.

- Type: `string`, default `127.0.0.1,0.0.0.0`
- Java code: `ConfigurationProperties.sslSubjectAlternativeNameIps(Set<String> sslSubjectAlternativeNameIps)`; on a
  `Configuration` instance, `configuration.addSslSubjectAlternativeNameIps(String... additionalSubjectAlternativeNameIps)`
  or `configuration.clearSslSubjectAlternativeNameIps()` add or clear addresses instead of replacing the whole set
- System property: `-Dmockserver.sslSubjectAlternativeNameIps=...`
- Environment variable: `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS=...`
- Property file: `mockserver.sslSubjectAlternativeNameIps=...`
- Example: `-Dmockserver.sslSubjectAlternativeNameIps="127.0.0.1,0.0.0.0"`

##### Maximum dynamic subject alternative names

The most dynamically discovered Subject Alternative Names (SANs) the generated server certificate accumulates. The
server adds a SAN for each new hostname it sees through SNI or the `Host` header, and regenerates the leaf certificate
each time. Without a cap, a client sending many distinct hostnames could grow the list without bound, using unbounded
memory and CPU and eventually producing a certificate too large for a TLS handshake.

When the cap is reached, the oldest dynamically discovered entry is evicted and a warning is logged. Explicitly
configured names, including the default `localhost` and any names set with `sslSubjectAlternativeNameDomains` or
`sslSubjectAlternativeNameIps`, are never evicted.

Raise it if you proxy more than 100 distinct hostnames through one server and see eviction warnings, or intermittent
certificate name-mismatch errors for hosts used earlier in a long session.

- Type: `integer`, default `100`
- Java code: `ConfigurationProperties.maxSubjectAlternativeNames(int maxSubjectAlternativeNames)`
- System property: `-Dmockserver.maxSubjectAlternativeNames=...`
- Environment variable: `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES=...`
- Property file: `mockserver.maxSubjectAlternativeNames=...`
- Example: `-Dmockserver.maxSubjectAlternativeNames=200`

##### Inbound X.509 certificate validity (days)

How many days the generated server (leaf) TLS certificate is valid for. The default of 397 keeps the certificate
within Apple's 825-day maximum for TLS server certificates (iOS 13, macOS 10.15); a 10-year certificate exceeds it and
can make TLS handshakes fail on Apple platforms. The server regenerates the certificate well before it expires, so a
long-running server never serves an expired certificate.

Raise it (for example to 3650) only if you depend on a long-lived certificate. A value of zero or less falls back to
the default. The dynamically generated certificate authority is unaffected and keeps its 10-year life.

- Type: `integer`, default `397`
- Java code: `ConfigurationProperties.sslCertificateLeafValidityInDays(int sslCertificateLeafValidityInDays)`
- System property: `-Dmockserver.sslCertificateLeafValidityInDays=...`
- Environment variable: `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS=...`
- Property file: `mockserver.sslCertificateLeafValidityInDays=...`
- Example: `-Dmockserver.sslCertificateLeafValidityInDays=3650`

#### Fixed (custom) inbound certificate authority X.509 and private key

##### Fixed inbound certificate authority private key

The file of a custom certificate authority for TLS. The private key must be a PKCS#8 or PKCS#1 PEM file and must match
the [certificate authority's X.509 certificate](#fixed-inbound-certificate-authority-x509-certificate-chain).

To convert a PKCS#1 PEM file to PKCS#8:
`openssl pkcs8 -topk8 -inform PEM -in private_key_PKCS_1.pem -out private_key_PKCS_8.pem -nocrypt`

- Type: `string`, default the CA private key bundled with MockServer
  (`org/mockserver/socket/PKCS8CertificateAuthorityPrivateKey.pem`)
- Java code: `ConfigurationProperties.certificateAuthorityPrivateKey(String certificateAuthorityPrivateKey)`
- System property: `-Dmockserver.certificateAuthorityPrivateKey=...`
- Environment variable: `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY=...`
- Property file: `mockserver.certificateAuthorityPrivateKey=...`
- Example: `-Dmockserver.certificateAuthorityPrivateKey="/some/existing/path"`

##### Fixed inbound certificate authority X.509 certificate chain

The file of a custom certificate authority for TLS. The certificate must be an X.509 PEM file and must match the
[certificate authority's private key](#fixed-inbound-certificate-authority-private-key).

- Type: `string`, default the CA certificate bundled with MockServer
  (`org/mockserver/socket/CertificateAuthorityCertificate.pem`)
- Java code: `ConfigurationProperties.certificateAuthorityCertificate(String certificateAuthorityCertificate)`
- System property: `-Dmockserver.certificateAuthorityCertificate=...`
- Environment variable: `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE=...`
- Property file: `mockserver.certificateAuthorityCertificate=...`
- Example: `-Dmockserver.certificateAuthorityCertificate="/some/existing/path"`

#### Fixed (custom) inbound private key and X.509

##### Fixed inbound private key

The path of a fixed private key for TLS connections into the server.

The private key must be a PKCS#8 or PKCS#1 PEM file, the key of the certificate in
[`x509CertificatePath`](#fixed-inbound-x509-certificate-chain).

[`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) must be the
certificate authority of that certificate (able to validate its signature).

To convert a PKCS#1 key to PKCS#8:
`openssl pkcs8 -topk8 -inform PEM -in private_key_PKCS_1.pem -out private_key_PKCS_8.pem -nocrypt`

It is ignored unless `x509CertificatePath` is also set.

- Type: `string`, default none
- Java code: `ConfigurationProperties.privateKeyPath(String privateKeyPath)`
- System property: `-Dmockserver.privateKeyPath=...`
- Environment variable: `MOCKSERVER_TLS_PRIVATE_KEY_PATH=...`
- Property file: `mockserver.privateKeyPath=...`
- Example: `-Dmockserver.privateKeyPath="/some/existing/path"`

##### Fixed inbound X.509 certificate chain

The path of a fixed X.509 certificate for TLS connections into the server.

The certificate must be an X.509 PEM file, the public key of the [`privateKeyPath`](#fixed-inbound-private-key) key.

[`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) must be the
certificate authority of this certificate (able to validate its signature).

It is ignored unless `privateKeyPath` is also set.

- Type: `string`, default none
- Java code: `ConfigurationProperties.x509CertificatePath(String x509CertificatePath)`
- System property: `-Dmockserver.x509CertificatePath=...`
- Environment variable: `MOCKSERVER_TLS_X509_CERTIFICATE_PATH=...`
- Property file: `mockserver.x509CertificatePath=...`
- Example: `-Dmockserver.x509CertificatePath="/some/existing/path"`

#### Inbound mTLS client authentication (for received requests)

##### Require inbound mTLS client authentication

Require mTLS (also called client authentication or two-way TLS) for every TLS connection or HTTPS request to the
server.

Client certificates must be signed by a CA in
[`tlsMutualAuthenticationCertificateChain`](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates) or by the
server's own CA, but never by the default CA bundled with MockServer, whose private key is published. The server
refuses to start if mTLS would trust only the bundled CA; see
[`tlsMutualAuthenticationAllowBundledCa`](#allow-inbound-mtls-to-trust-the-bundled-ca-unsafe) for the fixes.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.tlsMutualAuthenticationRequired(boolean enable)`
- System property: `-Dmockserver.tlsMutualAuthenticationRequired=...`
- Environment variable: `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED=...`
- Property file: `mockserver.tlsMutualAuthenticationRequired=...`
- Example: `-Dmockserver.tlsMutualAuthenticationRequired="true"`

> [!WARNING]
> **Not in this server.** MockServer's documentation also describes this setting in a WAR deployment, where the
> servlet container terminates TLS. This server has no WAR; it terminates TLS itself.

##### Fixed inbound mTLS client authentication X.509 certificate chain (for trusting client X.509 certificates)

The path of an X.509 certificate chain (a PEM file) for trusting (verifying the signatures of) client X.509
certificates in mTLS.

It is used when the server performs mTLS (client authentication) on inbound TLS connections because
[`tlsMutualAuthenticationRequired`](#require-inbound-mtls-client-authentication) is on.

MockServer's client also uses this property to trust the server's certificate
([below](#mockserverclient-trust-x509-certificate-chain-for-trusting-the-server-or-load-balancer-certificates)).

- Type: `string`, default none
- Java code: `ConfigurationProperties.tlsMutualAuthenticationCertificateChain(String certificateChain)`
- System property: `-Dmockserver.tlsMutualAuthenticationCertificateChain=...`
- Environment variable: `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=...`
- Property file: `mockserver.tlsMutualAuthenticationCertificateChain=...`
- Example: `-Dmockserver.tlsMutualAuthenticationCertificateChain="/some/existing/path"`

##### Allow inbound mTLS to trust the bundled CA (unsafe)

Let inbound mTLS ([`tlsMutualAuthenticationRequired`](#require-inbound-mtls-client-authentication) or
[`tlsMutualAuthenticationCertificateChain`](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates)) trust
client certificates signed by the default CA bundled with MockServer.

That CA's private key is published, so with this set **anyone can create a client certificate the server accepts**,
with any name, which also satisfies any client-certificate condition in your expectations. Use it only for throwaway
local tests. While it is set, a warning is logged whenever the bundled CA becomes trusted (at startup, when a
configuration change makes it trusted, and each time the TLS context is rebuilt to trust it).

Without it, the server refuses to start, and `PUT /mockserver/configuration` answers `400`, when mTLS would trust the
bundled CA. Instead, give the server its own CA with
[`certificateAuthorityCertificate`](#fixed-inbound-certificate-authority-x509-certificate-chain) and
[`certificateAuthorityPrivateKey`](#fixed-inbound-certificate-authority-private-key), set
[`dynamicallyCreateCertificateAuthorityCertificate`](#dynamically-create-inbound-certificate-authority-x509) to `true`,
or set `tlsMutualAuthenticationCertificateChain` to the CA that signs your client certificates. See
[Step 2](#step-2-data-plane-mtls-client-authentication-for-all-requests).

It can only be set at startup; `PUT /mockserver/configuration` cannot change it.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.tlsMutualAuthenticationAllowBundledCa(boolean allow)`
- System property: `-Dmockserver.tlsMutualAuthenticationAllowBundledCa=...`
- Environment variable: `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA=...`
- Property file: `mockserver.tlsMutualAuthenticationAllowBundledCa=...`
- Example: `-Dmockserver.tlsMutualAuthenticationAllowBundledCa="true"`

### Outbound client TLS and mTLS (for forwarded or proxied requests)

##### Outbound trusted certificates group

The set of certificates trusted for forwarded or proxied requests (TLS connections out of the server).

The server can only establish a TLS connection to an endpoint whose X.509 certificate is trusted under the trust
manager type:

- `ANY`: insecure, trusts every X.509 certificate and does no host name verification (the default);
- `JVM`: trusts the certificates a JVM trusts, and verifies the upstream host name against the certificate (unless
  [`forwardProxyTLSHostnameVerificationEnabled`](#outbound-host-name-verification) is `false`);
- `CUSTOM`: trusts the certificates in
  [`forwardProxyTLSCustomTrustX509Certificates`](#fixed-outbound-x509-certificate-trust-chain), and verifies the
  upstream host name against the certificate (unless `forwardProxyTLSHostnameVerificationEnabled` is `false`).

When the TLS connection to the upstream cannot be established (its certificate is not trusted or is for another host
name, the upstream does not speak TLS, it closes the connection during the handshake, or the handshake takes longer
than `socketConnectionTimeout`), the server answers the request `502 Bad Gateway` with a body that says why, such as
`TLS with the upstream failed: SSLHandshakeException: PKIX path building failed: ...`, and logs the failure as an error
with the request. An upstream that closes the connection during the handshake, which is also how some servers refuse a
TLS version or cipher they do not support, gives
`TLS with the upstream failed: SSLHandshakeException: upstream closed the connection during the TLS handshake`.

> [!WARNING]
> **Differs from MockServer.** This server has no JDK. `JVM` trusts the same roots as the JDK of MockServer's image
> (exported from it), checked by rustls; an untrusted issuer fails with the JDK's text (`PKIX path building failed…`),
> other certificate failures with a generic handshake error. See [the divergences](../divergences.md)
> ("`forwardProxyTLSX509CertificatesTrustManagerType=JVM` and the plain `HttpURLConnection` routes").

- Type: `string`, default `ANY`
- Java code: `ConfigurationProperties.forwardProxyTLSX509CertificatesTrustManagerType(ForwardProxyTLSX509CertificatesTrustManager trustManagerType)`;
  the parameter is the `org.mockserver.socket.tls.ForwardProxyTLSX509CertificatesTrustManager` enum (`ANY`, `JVM` or
  `CUSTOM`), not a string, for example
  `ConfigurationProperties.forwardProxyTLSX509CertificatesTrustManagerType(ForwardProxyTLSX509CertificatesTrustManager.CUSTOM)`
- System property: `-Dmockserver.forwardProxyTLSX509CertificatesTrustManagerType=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE=...`
- Property file: `mockserver.forwardProxyTLSX509CertificatesTrustManagerType=...`
- Example: `-Dmockserver.forwardProxyTLSX509CertificatesTrustManagerType="CUSTOM"`

##### Outbound host name verification

Whether to verify the upstream host name against its certificate when the server forwards or proxies over TLS with a
validating trust manager ([`forwardProxyTLSX509CertificatesTrustManagerType`](#outbound-trusted-certificates-group)
`JVM` or `CUSTOM`).

The default is `true`. Without host name verification, any certificate signed by a trusted CA, for any host name, would
be accepted, which would leave the server open to a man in the middle it believes it is protected from. So when you
opt into real upstream validation (`JVM` or `CUSTOM`), the upstream host name is verified against the certificate too.

It has no effect with the `ANY` trust manager type (the default), which trusts everything and does no host name
verification. Set it to `false` when you need to connect to an upstream whose certificate host name does not match the
address you connect to (common in testing) while still validating the certificate chain.

- Type: `boolean`, default `true`
- Java code: `ConfigurationProperties.forwardProxyTLSHostnameVerificationEnabled(false)`
- System property: `-Dmockserver.forwardProxyTLSHostnameVerificationEnabled=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED=...`
- Property file: `mockserver.forwardProxyTLSHostnameVerificationEnabled=...`
- Example: `-Dmockserver.forwardProxyTLSHostnameVerificationEnabled="false"`

#### Fixed (custom) outbound CA X.509, private key and X.509

##### Fixed outbound X.509 certificate trust chain

The path of a file of trusted X.509 certificate authority roots for forwarded or proxied requests (TLS connections out
of the server); the chain must be an X.509 PEM file.

The server can then only establish a TLS connection to an endpoint whose X.509 certificate chain is signed by one of
these certificates, that is where a path leads from the endpoint's certificate to one or more of them.

It takes effect only when
[`forwardProxyTLSX509CertificatesTrustManagerType`](#outbound-trusted-certificates-group) is `CUSTOM`; otherwise it is
ignored.

- Type: `string`, default none
- Java code: `ConfigurationProperties.forwardProxyTLSCustomTrustX509Certificates(String customX509Certificates)`
- System property: `-Dmockserver.forwardProxyTLSCustomTrustX509Certificates=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES=...`
- Property file: `mockserver.forwardProxyTLSCustomTrustX509Certificates=...`
- Example: `-Dmockserver.forwardProxyTLSCustomTrustX509Certificates="/some/existing/path"`

##### Fixed outbound client private key

The path of a private key for forwarded or proxied requests (TLS connections out of the server); it must be a PKCS#8
or PKCS#1 PEM file.

To convert a PKCS#1 key to PKCS#8:
`openssl pkcs8 -topk8 -inform PEM -in private_key_PKCS_1.pem -out private_key_PKCS_8.pem -nocrypt`

The key is used when the server needs mTLS (client authentication) for an outbound TLS connection.

If this file, or the certificate chain, is not valid PEM, every forward over TLS is answered `502 Bad Gateway` with the
body `connection to the upstream could not be set up: RuntimeException: Exception creating SSL context for client`,
and the error is logged with its cause. Such a forward is not retried and does not count against the forward circuit
breaker, because the upstream was never reached.

- Type: `string`, default none
- Java code: `ConfigurationProperties.forwardProxyPrivateKey(String privateKey)`
- System property: `-Dmockserver.forwardProxyPrivateKey=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY=...`
- Property file: `mockserver.forwardProxyPrivateKey=...`
- Example: `-Dmockserver.forwardProxyPrivateKey="/some/existing/path"`

##### Fixed outbound client X.509 certificate chain

The path of an X.509 certificate chain for forwarded or proxied requests (TLS connections out of the server); it must
be an X.509 PEM file.

The chain is used when the server needs mTLS (client authentication) for an outbound TLS connection.

- Type: `string`, default none
- Java code: `ConfigurationProperties.forwardProxyCertificateChain(String certificateChain)`
- System property: `-Dmockserver.forwardProxyCertificateChain=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN=...`
- Property file: `mockserver.forwardProxyCertificateChain=...`
- Example: `-Dmockserver.forwardProxyCertificateChain="/some/existing/path"`

##### Per-host outbound client certificate and key (mTLS)

Present a different client certificate and key for outbound mTLS depending on the upstream host the server connects
to. By default the fixed outbound client key and certificate above are used for every upstream; this property
overrides them per host.

The value is a comma-separated list of `host=certificateChainPath;privateKeyPath` entries. When the server opens a TLS
connection to a matching upstream host (matched case-insensitively), it presents that host's certificate and key; a
host not listed falls back to the fixed outbound client key and certificate (or, if those are not set, the server's
own generated certificate). Each certificate chain is an X.509 PEM file and each private key a PKCS#8 or PKCS#1 PEM
file.

- Type: `string`, default none
- Java code: `ConfigurationProperties.forwardProxyClientCertificatesByHost(String clientCertificatesByHost)`
- System property: `-Dmockserver.forwardProxyClientCertificatesByHost=...`
- Environment variable: `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST=...`
- Property file: `mockserver.forwardProxyClientCertificatesByHost=...`
- Example:
  `-Dmockserver.forwardProxyClientCertificatesByHost="api.corp.example=/certs/api-chain.pem;/certs/api-key.pem,billing.corp.example=/certs/billing-chain.pem;/certs/billing-key.pem"`

#### MockServer client

##### MockServerClient trust X.509 certificate chain (for trusting the server or load-balancer certificates)

The path of an X.509 certificate chain (a PEM file) that MockServer's client uses to trust (verify the signatures of)
the server's X.509 certificates. It is used only when the client calls the server over TLS.

It matters most when the client connects to the server through a load balancer or other TLS-terminating
infrastructure with its own X.509 certificate.

The server also uses this property to trust
[inbound mTLS client X.509 certificates](#fixed-inbound-mtls-client-authentication-x509-certificate-chain-for-trusting-client-x509-certificates).

- Type: `string`, default none
- Java code: `ConfigurationProperties.tlsMutualAuthenticationCertificateChain(String certificateChain)`
- System property: `-Dmockserver.tlsMutualAuthenticationCertificateChain=...`
- Environment variable: `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=...`
- Property file: `mockserver.tlsMutualAuthenticationCertificateChain=...`
- Example: `-Dmockserver.tlsMutualAuthenticationCertificateChain="/some/existing/path"`

## See also

- [Control plane mTLS authentication](control-plane-auth.md#control-plane-mtls-authentication): require mutual TLS
  client certificates on control-plane (expectation and verification) requests.
- [Control plane JWT authentication](control-plane-auth.md#control-plane-jwt-authentication): protect the control
  plane with bearer JWTs, instead of or as well as mTLS.
- [OAuth2](oauth2.md): mock OAuth2 and OpenID Connect token endpoints and JWKS discovery over TLS.
- [CORS](cors.md): cross-origin request handling for browser-based clients.
- [Configuration](configuration.md): how the properties on this page are set.

---

*Derived from MockServer's documentation, [HTTPS & TLS](https://www.mock-server.com/mock_server/HTTPS_TLS.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
