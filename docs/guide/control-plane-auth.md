# API security

How to lock down a server: who may use its REST API (the control plane), with mutual TLS, JWT, OIDC or HTTP Basic
authentication and role-based authorization, and which configuration values harden the rest of it.

Several techniques lock a deployment down:

- limit network access to the server, for example only on localhost;
- start the server on demand, just before the tests, and stop it straight after;
- disable or restrict cross-site requests with [CORS](cors.md);
- restrict what [Velocity and Mustache templates](#response-template-execution) can reach;
- authenticate every TCP connection with [mTLS](tls.md);
- authenticate every REST API (control plane) request with mTLS;
- authenticate every REST API (control plane) request with a JWT;
- authenticate every REST API (control plane) request with a username and password (HTTP Basic over HTTPS);
- set security-focused configuration values, listed under [Configuration hardening](#configuration-hardening) below.

**Proxy authentication.** When the server is used as an HTTP proxy, it supports **HTTP Basic proxy authentication**
(RFC 7235) on the data plane through three properties: `proxyAuthenticationUsername`, `proxyAuthenticationPassword`
and `proxyAuthenticationRealm`. With them set, the server answers `407 Proxy Authentication Required` and a
`Proxy-Authenticate: Basic realm="…"` header to any `CONNECT` or forwarded request without valid
`Proxy-Authorization` credentials. The mechanisms below secure the **control plane** (expectation management,
verification, retrieval and the rest), which is separate from this data-plane proxy authentication.

**Data-plane authentication.** To require credentials (HTTP Basic, a bearer token or an API key) on the mocked
endpoints themselves, set `dataPlaneAuthenticationRequired` and its related properties
([Configuration](configuration.md) says how a property is set). It applies however the server is started (the
binary, the image, the Helm chart, the Java launcher, Testcontainers), but not to DNS mocking.

**A common confusion.** The `MockServerClient.withProxyConfiguration()` method of MockServer's Java client configures
how the *client* connects to the server through an upstream proxy; it adds no authentication to the server. See
[Clients](clients.md).

## Control plane authentication

Authentication can be turned on for every control plane request (**create expectations**, **clear**, **reset**,
**verify**, **retrieve**, **stop** and the rest) with [mTLS](#control-plane-mtls-authentication),
[JWT](#control-plane-jwt-authentication), [OIDC](#control-plane-oidc-authentication),
[HTTP Basic](#control-plane-basic-authentication), or a combination.

If both mTLS and JWT are on, mTLS is checked first.

**Control plane authentication settings cannot be changed with `PUT /mockserver/configuration`.** Every setting that
decides who may use the control plane, or what each user may do (the mTLS, JWT, OIDC and Basic settings,
`controlPlaneAuthorizationEnabled` and `controlPlaneScopeMapping`), is fixed at startup as far as the control plane is
concerned. A `PUT` that supplies a different value is still answered, but the value is ignored and a warning is logged,
so nobody who can change the server's configuration over the network can switch authentication off, trust their own
keys or give themselves a role.

> [!WARNING]
> **Not in this server.** In Java MockServer, in-process code can still change these settings on a running server (a
> system property or a `Configuration` setter takes effect on the next request), so MockServer's documentation
> advises setting the CA chain on the `Configuration` instance the server starts with, out of reach of other code in
> the same JVM. This server runs as its own process: it reads its configuration when it starts, and the
> [Java launcher](../java-launcher.md) passes the JVM's `mockserver.*` properties to it at that moment only. Nothing
> in your JVM can change them afterwards.

### Control plane mTLS authentication

With mTLS authentication on, every control plane request must arrive over an mTLS connection whose client X.509
certificate validates against
[`controlPlaneTLSMutualAuthenticationCAChain`](#control-plane-mtls-authentication-ca-chain).

The server checks only the client's own certificate, the one whose private key the client used for the connection. It
must be signed by a CA in the chain, directly or through intermediate CA certificates the client sends after it; any
other certificate the client sends is used only to find that path and is never trusted on its own. The client
certificate must be in date (and so must any intermediate), must not itself be a CA certificate or self-signed, must
not be one of the certificates in the chain, must allow digital signatures if it lists key usages, and must allow
client authentication if it lists extended key usages. A self-signed client certificate is never accepted, even if you
put it in the chain: sign client certificates with a CA instead.

**A fix in MockServer.** MockServer 5.13.0 to 9.1.0 accepted a connection if *any* certificate the client sent could
be validated. Because a CA certificate is public, anyone who could reach the control plane could send their own
certificate followed by your CA certificate and be authenticated. Requiring client certificates for every connection
(`tlsMutualAuthenticationRequired`) did not stop this unless MockServer had its own CA: that check also trusts
MockServer's CA, which by default is the CA bundled with MockServer, whose private key is published. This server
checks as MockServer 9.2.0 does. If a MockServer of those versions that others could reach had control plane mTLS on,
treat its expectations, recorded traffic and settings as possibly read or changed by someone else.

**The bundled CA is never trusted for control plane mTLS.** If `controlPlaneTLSMutualAuthenticationCAChain` contains
the CA bundled with MockServer, the server refuses to start.

The server accepts only client certificates signed by a CA in that chain. If the chain is not set, it accepts client
certificates signed by its own CA certificate (`mockserver.certificateAuthorityCertificate`, or the CA it creates when
`mockserver.dynamicallyCreateCertificateAuthorityCertificate` is on), unless that is the bundled CA, which must not be
trusted for control plane client certificates. The server therefore refuses to start with control plane mTLS on, no
chain and the bundled CA, and answers `400` to a `PUT /mockserver/configuration` that would lead to that set-up by
changing the server's CA; the message says how to fix it: set `controlPlaneTLSMutualAuthenticationCAChain`, or give
the server its own CA with `mockserver.certificateAuthorityCertificate` and
`mockserver.certificateAuthorityPrivateKey`.

**Changed in MockServer 9.2.0.** Earlier MockServer versions also accepted client certificates signed by MockServer's
own CA certificate when `controlPlaneTLSMutualAuthenticationCAChain` was set. If your control plane client
certificates are signed by the server's CA, add that CA to the chain. If the server's CA is the bundled default, sign
your client certificates with your own CA instead. Earlier versions also started with control plane mTLS on, no chain
and the bundled CA; that set-up is now refused, as described above.

#### Enabled control plane mTLS authentication

Turn on mTLS authentication for control plane requests (create expectations, clear, reset, verify, retrieve, stop
and the rest).

When on, every control plane request must arrive over an mTLS connection whose client X.509 certificate is validated
with [`controlPlaneTLSMutualAuthenticationCAChain`](#control-plane-mtls-authentication-ca-chain).

Both `controlPlaneJWTAuthenticationRequired` and `controlPlaneTLSMutualAuthenticationRequired` can be on; mTLS is
checked first.

This setting is startup-only: set it before the server starts (system property, environment variable, properties
file or the launcher's `Configuration`). A `PUT /mockserver/configuration` cannot change it (a different value is
ignored and a warning is logged), so a caller of the control plane cannot change who may use it.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.controlPlaneTLSMutualAuthenticationRequired(boolean controlPlaneTLSMutualAuthenticationRequired)`
- System property: `-Dmockserver.controlPlaneTLSMutualAuthenticationRequired=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED=...`
- Property file: `mockserver.controlPlaneTLSMutualAuthenticationRequired=...`
- Example: `-Dmockserver.controlPlaneTLSMutualAuthenticationRequired="true"`

#### Control plane mTLS authentication CA chain

Path of the CA (trust) chain that validates client X.509 certificates when
[`controlPlaneTLSMutualAuthenticationRequired`](#enabled-control-plane-mtls-authentication) is on.

The server accepts only client certificates signed by a CA in this chain. If it is not set, the server accepts client
certificates signed by its own CA certificate, unless that is the bundled default CA: then the server refuses to start
(and refuses a configuration update that would lead there) until you set this chain or give the server its own CA with
`certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`.

In the JVM running MockServer's Java client, the same property holds the only CAs the client trusts for the server's
own certificate, so the client's value must include the CA that signed the server's certificate (the server's CA
certificate unless the server is given its own certificate).

The server refuses to start if this chain contains the CA bundled with MockServer, whose private key is published,
because anyone could then create an accepted client certificate. If the client and the server's launcher share this
property in one JVM, give the server its own CA with `mockserver.certificateAuthorityCertificate` and
`mockserver.certificateAuthorityPrivateKey` and put that CA in the chain.

This setting is startup-only, as above.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneTLSMutualAuthenticationCAChain(String controlPlaneTLSMutualAuthenticationCAChain)`
- System property: `-Dmockserver.controlPlaneTLSMutualAuthenticationCAChain=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN=...`
- Property file: `mockserver.controlPlaneTLSMutualAuthenticationCAChain=...`
- Example: `-Dmockserver.controlPlaneTLSMutualAuthenticationCAChain="/some/existing/path"`

#### Control plane mTLS authentication client private key

Path of the private key MockServer's client uses when
[`controlPlaneTLSMutualAuthenticationRequired`](#enabled-control-plane-mtls-authentication) is on, so that its control
plane requests are authorised.

For control plane requests to be authorised, the private key (`controlPlanePrivateKeyPath`) and the certificate
([`controlPlaneX509CertificatePath`](#control-plane-mtls-authentication-client-certificate)) must:

- be a valid key pair;
- be signed by one of the certificates in the CA chain
  [`controlPlaneTLSMutualAuthenticationCAChain`](#control-plane-mtls-authentication-ca-chain), directly or through
  intermediate CA certificates placed after it in `controlPlaneX509CertificatePath`;
- not be a CA certificate or a self-signed certificate.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlanePrivateKeyPath(String controlPlanePrivateKeyPath)`
- System property: `-Dmockserver.controlPlanePrivateKeyPath=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH=...`
- Property file: `mockserver.controlPlanePrivateKeyPath=...`
- Example: `-Dmockserver.controlPlanePrivateKeyPath="/some/existing/path"`

#### Control plane mTLS authentication client certificate

Path of the certificate MockServer's client uses when
[`controlPlaneTLSMutualAuthenticationRequired`](#enabled-control-plane-mtls-authentication) is on, so that its control
plane requests are authorised. The key pair must meet the conditions listed for the
[client private key](#control-plane-mtls-authentication-client-private-key).

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneX509CertificatePath(String controlPlaneX509CertificatePath)`
- System property: `-Dmockserver.controlPlaneX509CertificatePath=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH=...`
- Property file: `mockserver.controlPlaneX509CertificatePath=...`
- Example: `-Dmockserver.controlPlaneX509CertificatePath="/some/existing/path"`

### Control plane JWT authentication

With JWT authentication on, every control plane request needs a JWT in an **authorization** header, validated with
[`controlPlaneJWTAuthenticationJWKSource`](#control-plane-jwt-authentication-jwk-source). A request without a valid
one is answered `401`.

#### Enabled control plane JWT authentication

Turn on JWT authentication for control plane requests (create expectations, clear, reset, verify, retrieve, stop and
the rest).

When on, every control plane request needs a JWT in an **authorization** header, validated with
[`controlPlaneJWTAuthenticationJWKSource`](#control-plane-jwt-authentication-jwk-source).

Both `controlPlaneJWTAuthenticationRequired` and `controlPlaneTLSMutualAuthenticationRequired` can be on; mTLS is
checked first.

This setting, and every JWT setting below, is startup-only: set it before the server starts. A
`PUT /mockserver/configuration` cannot change it (a different value is ignored and a warning is logged), so a caller
of the control plane cannot change who may use it.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.controlPlaneJWTAuthenticationRequired(boolean controlPlaneJWTAuthenticationRequired)`
- System property: `-Dmockserver.controlPlaneJWTAuthenticationRequired=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED=...`
- Property file: `mockserver.controlPlaneJWTAuthenticationRequired=...`
- Example: `-Dmockserver.controlPlaneJWTAuthenticationRequired="true"`

#### Control plane JWT authentication JWK source

URL or file system path of the JWK source that validates JWT signatures when
[`controlPlaneJWTAuthenticationRequired`](#enabled-control-plane-jwt-authentication) is on.

For control plane requests to be authorised:

- they must include an **authorization** header, with the Bearer scheme, containing a JWT;
- the JWT must validate with a key in the JWK source.

For JWK, see the [JWK specification](https://openid.net/specs/draft-jones-json-web-key-03.html).

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneJWTAuthenticationJWKSource(String controlPlaneJWTAuthenticationJWKSource)`
- System property: `-Dmockserver.controlPlaneJWTAuthenticationJWKSource=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE=...`
- Property file: `mockserver.controlPlaneJWTAuthenticationJWKSource=...`
- Example: `-Dmockserver.controlPlaneJWTAuthenticationJWKSource="/some/existing/path"`

#### Control plane JWT authentication required audience

The audience claim (`aud`) a control-plane JWT must carry when JWT authentication is on. When empty (the default), the
audience is not checked: any validly signed token is accepted, whatever its audience. Set it to the audience your
issuer puts in tokens meant for this server, to reject tokens issued for other services.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.controlPlaneJWTAuthenticationExpectedAudience(String controlPlaneJWTAuthenticationExpectedAudience)`
- System property: `-Dmockserver.controlPlaneJWTAuthenticationExpectedAudience=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE=...`
- Property file: `mockserver.controlPlaneJWTAuthenticationExpectedAudience=...`
- Example: `-Dmockserver.controlPlaneJWTAuthenticationExpectedAudience="mockserver-control-plane"`

#### Control plane JWT authentication matching claims

Claims a control-plane JWT must carry with the given values when JWT authentication is on, as comma-separated
`key=value` items, for example `scope=internal public,sub=some_subject`.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneJWTAuthenticationMatchingClaims(Map<String, String> controlPlaneJWTAuthenticationMatchingClaims)`
- System property: `-Dmockserver.controlPlaneJWTAuthenticationMatchingClaims=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS=...`
- Property file: `mockserver.controlPlaneJWTAuthenticationMatchingClaims=...`
- Example: `-Dmockserver.controlPlaneJWTAuthenticationMatchingClaims="scope=internal,sub=user-123"`

#### Control plane JWT authentication required claims

Claims that must exist (with any value) on a control-plane JWT when JWT authentication is on, as comma-separated
names, for example `scope,sub`.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneJWTAuthenticationRequiredClaims(Set<String> controlPlaneJWTAuthenticationRequiredClaims)`
- System property: `-Dmockserver.controlPlaneJWTAuthenticationRequiredClaims=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS=...`
- Property file: `mockserver.controlPlaneJWTAuthenticationRequiredClaims=...`
- Example: `-Dmockserver.controlPlaneJWTAuthenticationRequiredClaims="scope,sub"`

### Control plane OIDC authentication

With OIDC authentication on, every control plane request needs a Bearer access token in an **authorization** header,
issued by an external OpenID Connect identity provider. The token's signature is verified against the provider's JWK
set (configured with [`controlPlaneOidcJwksUri`](#control-plane-oidc-jwks-uri) or discovered from
[`controlPlaneOidcIssuer`](#control-plane-oidc-issuer)), and its issuer, [audience](#control-plane-oidc-audience),
expiry and [required scopes](#control-plane-oidc-required-scopes) are checked. The verified subject is recorded as
the principal in the control plane audit log.

#### Enabled control plane OIDC authentication

Turn on verified OIDC authentication for control plane requests (create expectations, clear, reset, verify,
retrieve, stop and the rest), with access tokens issued by an external OpenID Connect identity provider.

When on, every control plane request must include a Bearer access token in an **authorization** header. The token's
signature is verified against the provider's JWK set, and its issuer, audience, expiry and required scopes are
checked. The verified subject (`sub`) is recorded as the principal in the control plane audit log.

The OIDC handler enforces these secure-by-default requirements; if any is not met, the server does not start the
handler and fails every control plane request closed with a `401`:

- At least one of [`controlPlaneOidcIssuer`](#control-plane-oidc-issuer) or
  [`controlPlaneOidcAudience`](#control-plane-oidc-audience) must be set: without either, any validly signed token from
  the JWK set would be accepted, whoever it was issued for.
- A remote [`controlPlaneOidcJwksUri`](#control-plane-oidc-jwks-uri) (or the issuer used for discovery) must use
  `https://`. Plain `http://` is allowed only for `localhost` and loopback addresses (local testing).
- Tokens must carry an `exp` (expiry) claim, and are verified only with asymmetric signing algorithms (RS\*, PS\*,
  ES\*, EdDSA): HMAC and unsigned (`alg=none`) tokens are always rejected.

When a control plane request fails OIDC authentication, the client gets a generic `Unauthorized for control plane`
answer; the detailed reason (the expected issuer, audience or scopes) is written only to the server's log.

`controlPlaneOidcAuthenticationRequired` can be on alongside `controlPlaneTLSMutualAuthenticationRequired` and/or
`controlPlaneJWTAuthenticationRequired`; every handler that is on must then pass.

This setting, and every OIDC setting below, is startup-only: set it before the server starts. A
`PUT /mockserver/configuration` cannot change it (a different value is ignored and a warning is logged), so a caller
of the control plane cannot change who may use it.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.controlPlaneOidcAuthenticationRequired(boolean controlPlaneOidcAuthenticationRequired)`
- System property: `-Dmockserver.controlPlaneOidcAuthenticationRequired=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED=...`
- Property file: `mockserver.controlPlaneOidcAuthenticationRequired=...`
- Example: `-Dmockserver.controlPlaneOidcAuthenticationRequired="true"`

#### Control plane OIDC issuer

The issuer (`iss`) required on control plane OIDC tokens. When [`controlPlaneOidcJwksUri`](#control-plane-oidc-jwks-uri)
is not set, the JWKS URI is discovered from this issuer's discovery document at
`{issuer}/.well-known/openid-configuration`.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneOidcIssuer(String controlPlaneOidcIssuer)`
- System property: `-Dmockserver.controlPlaneOidcIssuer=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER=...`
- Property file: `mockserver.controlPlaneOidcIssuer=...`
- Example: `-Dmockserver.controlPlaneOidcIssuer="https://idp.example.com"`

#### Control plane OIDC JWKS URI

The JWKS URI that verifies control plane OIDC token signatures. If not set, it is discovered from the issuer's
discovery document. A remote URI must use `https://` (plain `http://` is allowed only to `localhost` and loopback); a
file path can also be used.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneOidcJwksUri(String controlPlaneOidcJwksUri)`
- System property: `-Dmockserver.controlPlaneOidcJwksUri=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI=...`
- Property file: `mockserver.controlPlaneOidcJwksUri=...`
- Example: `-Dmockserver.controlPlaneOidcJwksUri="https://idp.example.com/.well-known/jwks.json"`

#### Control plane OIDC audience

The audience claim (`aud`) required on control plane OIDC tokens.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneOidcAudience(String controlPlaneOidcAudience)`
- System property: `-Dmockserver.controlPlaneOidcAudience=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE=...`
- Property file: `mockserver.controlPlaneOidcAudience=...`
- Example: `-Dmockserver.controlPlaneOidcAudience="mockserver-control-plane"`

#### Control plane OIDC required scopes

Scopes that must all be present on a control plane OIDC token before it is accepted, as comma-separated values, for
example `mockserver.read,mockserver.write`.

- Type: `string`, default none
- Java code: `ConfigurationProperties.controlPlaneOidcRequiredScopes(Set<String> controlPlaneOidcRequiredScopes)`
- System property: `-Dmockserver.controlPlaneOidcRequiredScopes=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES=...`
- Property file: `mockserver.controlPlaneOidcRequiredScopes=...`
- Example: `-Dmockserver.controlPlaneOidcRequiredScopes="mockserver.read,mockserver.write"`

#### Control plane OIDC scope claim

The name of the claim that holds the granted scopes on a control plane OIDC token. The default, `scope`, is read as a
space-delimited string; array claims such as `scp`, `roles` or `groups` are also supported.

- Type: `string`, default `scope`
- Java code: `ConfigurationProperties.controlPlaneOidcScopeClaim(String controlPlaneOidcScopeClaim)`
- System property: `-Dmockserver.controlPlaneOidcScopeClaim=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM=...`
- Property file: `mockserver.controlPlaneOidcScopeClaim=...`
- Example: `-Dmockserver.controlPlaneOidcScopeClaim="scp"`

Once OIDC authentication verifies a principal, its scopes or groups can be mapped to a coarse control-plane role
(`read`, `mutate` or `admin`) that authorizes each operation; see
[Control plane authorization](#control-plane-authorization).

### Control plane Basic authentication

With Basic authentication on, control plane requests can authenticate with a username and password in an
**authorization** header (`Authorization: Basic ...`), which every HTTP client and browser supports. It suits shared
test environments where issuing certificates or tokens is more than you need.

- **Passwords are never configured in plain text.** Each user is configured with a bcrypt, argon2 or PBKDF2 hash of
  their password, for example the output of `htpasswd -nbB -C 12 admin 'my password'`.
- **HTTPS only.** Credentials sent over plain HTTP are refused, so connect with `https://` (the server serves HTTP and
  HTTPS on the same port).
- **Password guessing is slowed down.** After 5 wrong passwords from one address, that address must wait before
  trying again, starting at 1 second and doubling up to 60 seconds. Users who already logged in are not affected, but
  clients behind one shared address (a NAT gateway or a load balancer) share the wait for new logins.
- **It is an alternative, not an extra check.** With mTLS, JWT or OIDC also on, a request is accepted if it has valid
  Basic credentials **or** passes the other methods that are on, so you can give scripts a password while services
  keep using tokens.
- **Who did what is recorded.** The user name is the principal in the control plane audit log, and the optional
  scopes configured for a user decide its role when [authorization](#control-plane-authorization) is on.
- A request refused over HTTPS gets a `WWW-Authenticate: Basic` challenge, so a browser opening the dashboard over
  HTTPS prompts for the username and password; over plain HTTP it does not, so a browser is never asked to send the
  password unencrypted.
- **Passwords are kept out of logs.** Control plane requests are recorded in the server's log (what `retrieve`, the
  dashboard and the logged entries show) with their credentials masked, whether they succeed, fail or are cut short,
  at every log level. The exception is `TRACE`, which also prints the raw network traffic, headers included, to the
  console, so do not run `TRACE` where that output is shared. Every MockServer client warns if you configure Basic
  credentials on a plain HTTP connection.

For example, with a user `admin` whose password is `my password`, a server started with

```sh nocheck
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS="$(htpasswd -nbB -C 12 admin 'my password')" \
mock-server -serverPort 1080
```

answers a control plane request over HTTPS with the credentials, and refuses one without them (`401`, with a
`WWW-Authenticate: Basic realm="MockServer control plane"` challenge) or one over plain HTTP (`401`, no challenge):

```sh nocheck
curl -k -X PUT -u 'admin:my password' "https://localhost:1080/mockserver/retrieve?type=active_expectations"
```

The settings are fixed at startup and cannot be changed with `PUT /mockserver/configuration`. Every MockServer client
can send Basic credentials, on its HTTP requests and on the WebSockets it opens for callbacks and breakpoints; for
example in Java:

```java
new MockServerClient("localhost", 1080)
    .withSecure(true)
    .withControlPlaneBasicAuthentication("admin", System.getenv("MOCKSERVER_PASSWORD"));
```

#### Enabled control plane Basic authentication

Accept HTTP Basic credentials (a username and password) for control plane requests (create expectations, clear,
reset, verify, retrieve, stop and the rest). The users are configured with
[`controlPlaneBasicAuthenticationCredentials`](#control-plane-basic-authentication-credentials) or
[`controlPlaneBasicAuthenticationUsersFile`](#control-plane-basic-authentication-users-file).

Basic credentials are accepted only over HTTPS: a request that sends them over plain HTTP is refused with a `401`,
because anyone on the network path could read the password, and a plain-HTTP `401` never asks a browser for a
password. After 5 wrong passwords from one address, that address must wait (1 second, then 2, 4, ... up to 60
seconds) before new credentials are checked again. A user who already logged in successfully is not locked out.
Clients that reach the server through one shared address, such as a NAT gateway or a load balancer that hides client
addresses, share that wait, so one client guessing passwords slows down new logins for all of them.

Basic is an **alternative** to the other control plane authentication methods: when it is on alongside
[mTLS](#enabled-control-plane-mtls-authentication), [JWT](#enabled-control-plane-jwt-authentication) or
[OIDC](#enabled-control-plane-oidc-authentication), a request is accepted if it has valid Basic credentials **or** it
passes the other methods that are on. The user name is recorded as the principal in the control plane audit log.

This setting is fixed at startup: `PUT /mockserver/configuration` cannot change it.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.controlPlaneBasicAuthenticationRequired(boolean controlPlaneBasicAuthenticationRequired)`
- System property: `-Dmockserver.controlPlaneBasicAuthenticationRequired=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=...`
- Property file: `mockserver.controlPlaneBasicAuthenticationRequired=...`
- Example: `-Dmockserver.controlPlaneBasicAuthenticationRequired="true"`

#### Control plane Basic authentication credentials

The users allowed to use the control plane with Basic authentication, each as `username:passwordHash` or
`username:passwordHash:scopes`, separated by `;` or new lines.

**Plain-text passwords are refused.** The password must be given as a hash in one of these formats:

- **bcrypt** (`$2y$`, `$2b$`, `$2a$`), for example from `htpasswd -nbB -C 12 admin 'my password'`, whose output line
  can be used as it is;
- **argon2** (`$argon2id$`, `$argon2i$`, `$argon2d$`), for example from
  `echo -n 'my password' | argon2 "$(openssl rand -hex 8)" -id -e`;
- **PBKDF2** (`$pbkdf2-sha256$`, `$pbkdf2-sha512$`), for example from Python's passlib:
  `pbkdf2_sha256.hash('my password')`.

The optional scopes (separated by spaces or commas) give the user roles when
[control plane authorization](#control-plane-authorization) is on: `controlPlaneScopeMapping` maps them to roles, as
it maps OIDC scopes.

Work factors must be sensible: bcrypt cost 4 to 16, PBKDF2 10,000 to 10,000,000 iterations, and argon2 at most
256 MiB of memory, 16 passes and 16 lanes, because every password check runs while requests wait. The server warns at
startup about a hash below current OWASP guidance (bcrypt cost 10, PBKDF2-SHA256 600,000 iterations, argon2id 19 MiB
with 2 passes); `htpasswd -B` defaults to cost 5, so pass `-C 12`.

The server refuses to start if Basic authentication is on and no users are configured, or any entry is not in one of
these formats or is outside these limits. The value is hidden in the printed configuration and is never returned by
`GET /mockserver/configuration`. It is fixed at startup.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.controlPlaneBasicAuthenticationCredentials(String controlPlaneBasicAuthenticationCredentials)`
- System property: `-Dmockserver.controlPlaneBasicAuthenticationCredentials=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=...`
- Property file: `mockserver.controlPlaneBasicAuthenticationCredentials=...`
- Example: `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS='admin:$2y$12$Qv0yN...:platform-admins;ci:$2y$12$9fT2a...:qa-team'`

#### Control plane Basic authentication users file

Path of a file of control plane Basic authentication users, one `username:passwordHash[:scopes]` per line, in the same
formats as [`controlPlaneBasicAuthenticationCredentials`](#control-plane-basic-authentication-credentials). This is the
format `htpasswd -B` writes, so a file it maintains can be used directly. Blank lines and lines starting with `#` are
ignored. Users from the file and from `controlPlaneBasicAuthenticationCredentials` are combined.

The file holds password hashes, so make it readable only by the user the server runs as. It is read when the server
starts, and again whenever another control plane authentication setting changes while the server runs.

- Type: `string`, default `""`
- Java code: `ConfigurationProperties.controlPlaneBasicAuthenticationUsersFile(String controlPlaneBasicAuthenticationUsersFile)`
- System property: `-Dmockserver.controlPlaneBasicAuthenticationUsersFile=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE=...`
- Property file: `mockserver.controlPlaneBasicAuthenticationUsersFile=...`
- Example: `-Dmockserver.controlPlaneBasicAuthenticationUsersFile="/etc/mockserver/control-plane.htpasswd"`

#### Control plane Basic authentication allow insecure (tests only)

**For tests only.** Accept control plane Basic credentials sent over plain HTTP. Without TLS the password crosses the
network in a form anyone on the path can decode, so never turn this on where the network is shared. Behind a proxy
that terminates TLS, have the proxy connect to the server over HTTPS instead. The server logs a warning at startup when
this is on. It is fixed at startup.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.controlPlaneBasicAuthenticationAllowInsecure(boolean controlPlaneBasicAuthenticationAllowInsecure)`
- System property: `-Dmockserver.controlPlaneBasicAuthenticationAllowInsecure=...`
- Environment variable: `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE=...`
- Property file: `mockserver.controlPlaneBasicAuthenticationAllowInsecure=...`
- Example: `-Dmockserver.controlPlaneBasicAuthenticationAllowInsecure="true"`

## Control plane authorization

Once a principal is [authenticated](#control-plane-authentication), you can add a coarse **role-based authorization**
check on top. Authorization maps the verified principal's OIDC scopes or groups, or the scopes configured for a
[Basic authentication](#control-plane-basic-authentication) user, to one of three hierarchical roles, and enforces them
on every control-plane operation.

**Prerequisite:** authorization needs a verified principal, so [OIDC](#control-plane-oidc-authentication) or
[Basic](#control-plane-basic-authentication) authentication must be configured. Without authentication there is no
principal, and authorization has nothing to enforce.

**Limitations:**

- The health and lifecycle probes `/mockserver/status` and `/mockserver/ready` are **neither authenticated nor
  authorized**: they are always reachable, so health-check infrastructure never needs credentials.
  (`/mockserver/bind` and `/mockserver/stop` *are* authenticated when control-plane authentication is on.)
- The dashboard (`/mockserver/dashboard`, [Dashboard](dashboard.md)) and its live UI WebSocket require the **same control-plane
  authentication** as every other control-plane endpoint when it is on; otherwise anyone with network reach could read
  all captured traffic. The dashboard is a read, so a `read` role may view it. With no control-plane authentication
  configured (the default) the dashboard stays open. Because a browser cannot attach a bearer token to a WebSocket, a
  dashboard behind token or OIDC authentication must be served through an authenticating reverse proxy (or use mutual
  TLS).
- The server's own MCP control plane (*MCP setup*) (`/mockserver/mcp`) is authenticated (the bearer token is
  validated), but per-tool authorization is **not enforced**. Treat any authenticated MCP session as able to mutate.
- The Prometheus scrape endpoint `/mockserver/metrics` goes through the **same control-plane authentication and
  authorization gate** as every other control-plane endpoint. Control-plane authentication is opt-in and off by
  default, so an unauthenticated Prometheus or OpenTelemetry scrape keeps working on a default instance; once you turn
  it on, the scraper needs control-plane credentials like any other client, and an unauthenticated scrape is refused
  like any other control-plane request. See
  [Securing the metrics scrape endpoint](#securing-the-metrics-scrape-endpoint) for what its labels can expose and how
  to lock it down further.

### Roles

The three roles form a strict hierarchy. A principal granted a higher role satisfies every requirement at or below it:

| Role | Permits | Examples |
| --- | --- | --- |
| **read** | Read-only control-plane operations: every `GET`, and the `PUT`s that only read | `retrieve` (except with `extractBodiesLargerThan` or `forwardUnmatchedTo`, which change server state and need **mutate**), `verify`, `verifySequence`, `verifySLO`, `diff`, `explainUnmatched`, `explain`, `debugMismatch`, `lint`, `files/retrieve`, `files/list` |
| **mutate** | Everything `read` permits, plus every mutating operation | `expectation`, `clear`, `reset`, `configuration`, `chaosExperiment`, `template/test`, the LLM endpoints |
| **admin** | Everything `mutate` permits (reserved for future fine-grained admin operations) | Currently the same as `mutate` |

### Configuration

Turn authorization on with `controlPlaneAuthorizationEnabled` (default `false`) and map scope or group values to roles
with `controlPlaneScopeMapping`:

| Property | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | `false` | Turn on coarse role-based authorization of every control-plane request. Needs a verified principal (OIDC or Basic authentication configured). |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | *empty* | Comma-separated `scope=role` pairs mapping a principal's scope or group value to a role (`read`, `mutate` or `admin`). Example: `platform-admins=admin,qa-team=mutate,viewers=read` |

**Example, as system properties:**

```text
-Dmockserver.controlPlaneAuthorizationEnabled=true
-Dmockserver.controlPlaneScopeMapping=platform-admins=admin,qa-team=mutate,viewers=read
```

**Example, in Java** (MockServer's `ConfigurationProperties`, set before the [Java launcher](../java-launcher.md)
starts the server):

```java
ConfigurationProperties.controlPlaneAuthorizationEnabled(true);
ConfigurationProperties.controlPlaneScopeMapping(Map.of(
    "platform-admins", ControlPlaneRole.ADMIN,
    "qa-team",         ControlPlaneRole.MUTATE,
    "viewers",         ControlPlaneRole.READ
));
```

### Behaviour

- **Fail-closed:** a principal whose scopes map to no role in `controlPlaneScopeMapping` is denied every mutation
  (and every read unless a `read` or higher role is mapped). An unmapped or blank role value grants nothing.
- **Denied requests are answered `403`.** The body is a generic `Forbidden for control plane` message. The detailed
  reason (the granted role and the required one) is logged on the server only, so the authorization policy is not
  disclosed to the client.
- **Denials are recorded in the audit log** with `outcome=FORBIDDEN`. Authorized requests are recorded with
  `outcome=AUTHORIZED`.
- **A principal may hold several scopes.** The highest role of all the matched scopes wins (a token with both the
  `viewers` and `qa-team` scopes is granted `mutate` by the mapping above).

## Configuration hardening

For the most security-focused deployment, set the properties below to the values shown. Each can be set as a system
property (`-Dmockserver.<name>=<value>`), an environment variable (`MOCKSERVER_<NAME>`) or in a properties file; see
[Configuration](configuration.md) for the syntax. The server logs a warning at startup for each of `localBoundIP`,
`attemptToProxyIfNoMatchingExpectation`, `forwardProxyBlockPrivateNetworks` and the parsing limits left unset, naming
the safer default a future major release will adopt.

### Network exposure

- `mockserver.localBoundIP=127.0.0.1`: bind the listener to the loopback interface, so the server is reachable only
  from the local host. Inside a container, set it to `0.0.0.0` and restrict access at the container, network or
  orchestration layer instead.
- `mockserver.attemptToProxyIfNoMatchingExpectation=false`: answer `404 Not Found` to any request that matches no
  expectation, so the server serves only the traffic you defined and does not forward unmatched requests upstream.

### Securing the metrics scrape endpoint

The Prometheus scrape endpoint `GET /mockserver/metrics` goes through the same control-plane authentication and
authorization gate as every other control-plane endpoint (`/dashboard`, `/openapi.yaml` and every `retrieve`).
Control-plane authentication is **opt-in and off by default**, so an unauthenticated Prometheus or OpenTelemetry scrape
keeps working on a default instance. If you turn control-plane authentication on, the scraper must present
control-plane credentials like any other client; there is no separate opt-out for this one endpoint, since leaving it
open would contradict the intent to lock the control plane down.

On a default instance (control-plane authentication off), be aware of what its labels can reveal to anyone with
network reach:

- **Upstream and proxy destinations**: the forward and proxy series carry an `upstream_host` label (the host only,
  never the full URL or path), exposing which backends the server forwards to. At most 500 distinct hosts get their
  own label; any further hosts are grouped under `_other`.
- **LLM cost and token metadata**: when LLM response mocking ([LLM response mocking](llm-response-mocking.md)) is used,
  `mock_server_llm_input_tokens`, `mock_server_llm_output_tokens` and `mock_server_llm_cost_usd` are labelled by
  `provider` and `model`.

To secure it, choose whichever fits your deployment (they combine):

- **Disable it entirely**: `mockserver.metricsEnabled=false` (the default) disables the endpoint;
  `/mockserver/metrics` answers `404 Not Found` and no metrics are exposed. Leave it off unless you are scraping.
- **Restrict access at the network layer**: do not expose the server's port publicly. Bind to loopback
  (`mockserver.localBoundIP=127.0.0.1`), keep it on an internal network, or restrict it with a firewall rule or a
  Kubernetes `NetworkPolicy` that admits only your Prometheus scraper.
- **Prefer push-based export**: both OpenTelemetry OTLP metrics export (`mockserver.otelMetricsEnabled`) and
  Prometheus Remote-Write (`mockserver.prometheusRemoteWriteEnabled`) **push** the same metrics to your backend and
  expose no scrape endpoint at all ([Observability](observability.md)). With metrics pushed and `metricsEnabled=false`,
  there is nothing to lock down on the server.

With metrics off (the default), the endpoint is not there:

```bash status=404
curl -i "http://localhost:1080/mockserver/metrics"
```

### Forwarding and proxying

- `mockserver.forwardProxyBlockPrivateNetworks=true`: reject forward and proxy targets that resolve to loopback,
  link-local, RFC 1918 private, carrier-grade NAT (`100.64.0.0/10`) or cloud-metadata addresses (such as
  `169.254.169.254`), keeping forwarded requests off internal networks (SSRF protection). It is fixed at startup, so a
  control-plane request cannot switch it off.
- `mockserver.forwardProxyAllowedHosts=api.example.com,*.partner.example` and/or
  `mockserver.forwardProxyDeniedHosts=10.0.0.0/8`: limit forwards, proxied and replayed requests, webhooks and OpenAPI
  spec fetches by URL to the hosts you list, or keep them away from the hosts, domains and CIDR blocks you list (the
  deny list wins). CIDR blocks are matched against the address a name resolves to as well, so DNS rebinding cannot get
  round them when the server connects directly (an upstream proxy resolves names itself). Both are fixed at startup,
  so a control-plane request cannot widen them.
- `mockserver.forwardProxyTLSX509CertificatesTrustManagerType=JVM`: validate upstream HTTPS certificates against a
  standard set of trusted roots. To trust a specific private CA, use `=CUSTOM` together with
  `mockserver.forwardProxyTLSCustomTrustX509Certificates` pointing at your CA bundle.

> [!WARNING]
> **Differs from MockServer.** On MockServer, `JVM` means the JDK's trust store under the JDK's rules. This server has
> no JDK: `JVM` trusts the same roots, exported from the JDK of MockServer's image, checked by rustls, and only an
> untrusted issuer fails with the JDK's message. See [the divergences](../divergences.md)
> ("`forwardProxyTLSX509CertificatesTrustManagerType=JVM` and the plain `HttpURLConnection` routes").

### TLS protocols

- `mockserver.tlsAllowInsecureProtocols=false`: negotiate TLSv1.2 and above only, excluding the deprecated TLSv1 and
  TLSv1.1. Set `mockserver.tlsProtocols` to `TLSv1.3` to require the most modern protocol.

### Response template execution

If you use response templates ([Response templates](response-templates.md)), templates cannot reach outside the template engine by default,
so this hardening is already in place and nothing needs configuring (templates you do not use carry no risk):

- `mockserver.velocityDisallowClassLoading` defaults to `true`: Velocity templates cannot load classes. Setting it to
  `false` re-opens that on MockServer, which on an exposed control plane is a remote-code-execution path.

> [!WARNING]
> **Not in this server.** MockServer's `javascriptAllowedClasses` limits which Java classes a JavaScript template can
> reach through `Java.type(...)`. This server has no JavaScript engine (nor does MockServer's own image), so a
> JavaScript template does not run at all and the `javascript*` settings have no effect. Write templates in Velocity
> or Mustache.

### Request parsing limits

The request line and headers are bounded by default (64 KiB and 256 KiB), so a single client cannot exhaust memory
with an oversized request. If every client you expect sends ordinary requests, tighten the bounds further:

- `mockserver.maxInitialLineLength=8192`: cap the request line (method, URI and version) at 8 KiB.
- `mockserver.maxHeaderSize=16384`: cap the combined request headers at 16 KiB, over HTTP/1.1, HTTP/2 and HTTP/3
  (where the URL counts as a header). The same cap applies to the response headers the server reads from an upstream
  server when it forwards or proxies.
- `mockserver.maxChunkSize=16384`: cap a single chunk of chunked transfer encoding at 16 KiB.

The body-size limits `mockserver.maxRequestBodySize` and `mockserver.maxResponseBodySize` bound the payload size.

### Control plane and CORS

- Require authentication on every control-plane request: turn on [mTLS, JWT, OIDC or Basic](#control-plane-authentication)
  as described above.
- `mockserver.controlPlaneCorsAllowOrigin`: by default only pages on `localhost`, and pages the server serves itself
  when reached by localhost, an IP address, a single-word name, a name ending in `.svc`, `.svc.cluster.local` or
  `.internal`, or a `controlPlaneTrustedHostSuffixes` entry, can use the control plane from a browser. Add only the
  origins you trust, never `*`, and keep `mockserver.corsAllowCredentials=false` unless credentialed cross-origin
  requests are needed. `mockserver.corsAllowOrigin` only affects mocked and proxied responses. See
  [CORS](cors.md#which-web-pages-can-use-the-servers-own-api).
- What the browser-origin check does not stop: a DNS-rebinding attack by someone who controls the victim's name
  lookups (a hostile Wi-Fi network, a spoofing machine on the local network, the cluster's DNS), which works on any
  trusted name except an IP address or `localhost`; a DNS-rebinding attack on a public name you have trusted through
  `controlPlaneCorsAllowOrigin` or `controlPlaneTrustedHostSuffixes` (a malicious site points that name at the server,
  so the browser treats the server as part of that site); and any site visited in a browser that uses the server as
  its proxy. Control-plane authentication stops all of these: the attacker's page has no credentials to send.

## See also

- [HTTPS and TLS](tls.md#control-plane-mtls-securing-the-management-api-only): generate and trust the client certificates used for
  control-plane mutual TLS.
- [OAuth2](oauth2.md): mock the OAuth2 and OpenID Connect token and JWKS endpoints that issue the JWTs used for
  authentication.
- [CORS](cors.md): harden cross-origin access to the control plane (see also
  [the CORS hardening note above](#control-plane-and-cors)).
- [Configuration](configuration.md): how the properties on this page are set.
- [HTTPS and TLS](tls.md): the certificate and key configuration used by control-plane mTLS.
- [Control plane authorization](#control-plane-authorization): role-based authorization on top of OIDC or Basic
  authentication.

---

*Derived from MockServer's documentation, [API Security](https://www.mock-server.com/mock_server/control_plane_authorisation.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
