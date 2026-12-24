# Control plane authentication

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/control-plane-auth.md) · [中文](../i18n/zh/guide/control-plane-auth.md) · [Español](../i18n/es/guide/control-plane-auth.md)
<!-- languages:end -->

<!-- example-env: MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read -->

Anyone who can reach the server's port can, by default, create expectations, read every recorded request and reset
the server. That suits a server on your laptop that lives as long as a test run. A server shared by a team, or one
other machines can reach, should ask who is calling its own API (the **control plane**, every path under
`/mockserver/`) and what each caller may do. This page sets that up, then lists the settings that harden the rest of
a shared server.

The examples follow a team's shared test server: the CI pipeline, user `ci`, loads expectations and resets the server;
developers, user `viewer`, may only look at what it recorded.

```mermaid
flowchart TD
    accTitle: The checks a control plane request passes
    accDescr: A request under /mockserver/ is checked for its browser origin, then for credentials, then for the caller's role, before the server handles it.
    R["PUT /mockserver/expectation"] --> O{"Sent by a browser page the server does not trust?"}
    O -->|yes| F1["403 Forbidden"]
    O -->|no| A{"Valid certificate, token or password?"}
    A -->|no| U["401 Unauthorized"]
    A -->|yes| Z{"Does the caller's role allow this operation?"}
    Z -->|no| F2["403 Forbidden"]
    Z -->|yes| H["The server handles it"]
```

The first check, on the browser's `Origin`, is always on: [CORS](cors.md#which-web-pages-can-use-the-servers-own-api)
describes it. The other two are off until you turn them on, as below. The requests your code sends to mocked paths
(the **data plane**) pass none of them.

## Require a password for the API

HTTP Basic authentication is the quickest to set up: a user name and a password, which every HTTP client and browser
can send. The server never holds the password itself, only a hash of it. Make one per user with `htpasswd`:

```sh nocheck
htpasswd -nbB -C 12 ci 'tea-for-two'
```

```text
ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi
```

Start the server with the users, separated by `;`. The third field of each, after the hash, is optional: it names
the groups the user belongs to, which [Give each caller a role](#give-each-caller-a-role) uses.

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
  -e 'MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers' \
  -e MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true \
  -e MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read \
  quay.io/oxidestack/mock-server:9.4.1
```

The server takes Basic credentials over HTTPS only, which it serves on the same port as HTTP. Create an expectation
as `ci`; `-k` accepts the server's own certificate ([HTTPS and TLS](tls.md) says how to trust it instead):

```bash status=201
curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Without credentials, the request is refused with `401` and a challenge, so a browser opening the dashboard over
HTTPS asks for the user name and password:

```bash status=401
curl -ski -X PUT https://localhost:1080/mockserver/reset
```

```text
HTTP/2 401
www-authenticate: Basic realm="MockServer control plane", charset="UTF-8"
content-type: text/plain; charset=utf-8

Unauthorized for control plane - no basic authorization header found
```

The same credentials over plain HTTP are refused too, with no challenge, so a browser is never asked to send the
password unencrypted:

```bash status=401
curl -s -u 'ci:tea-for-two' -X PUT http://localhost:1080/mockserver/reset
```

```text
Unauthorized for control plane - basic authentication requires TLS
```

The mocked paths stay open; your code under test needs no credentials:

```bash
curl -s http://localhost:1080/inventory/42
```

### From test code

Each client sends the credentials on every control plane request, and on the WebSockets it opens for callbacks and
breakpoints. Connect over TLS, as the server requires:

<!-- tabs -->

**Java**

```java
MockServerClient mockServer = new MockServerClient("mocks.example.com", 1080)
    .withSecure(true)
    .withControlPlaneBasicAuthentication("ci", System.getenv("MOCKS_PASSWORD"));
```

**JavaScript**

```javascript
const mockServer = mockServerClient('mocks.example.com', 1080, '', true, undefined, {
  basicAuthUsername: 'ci',
  basicAuthPassword: process.env.MOCKS_PASSWORD,
});
```

**Python**

```python
import os

mock_server = MockServerClient(
    "mocks.example.com",
    1080,
    secure=True,
    control_plane_basic_auth=("ci", os.environ["MOCKS_PASSWORD"]),
)
```

**REST API**

```bash
curl -sk -u 'ci:tea-for-two' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

<!-- /tabs -->

### What the server does with passwords

- **Hashes only.** A plain-text password is refused, and so is an unknown hash format: bcrypt (`$2y$`, `$2b$`,
  `$2a$`, from `htpasswd -B`), argon2 (`$argon2id$`, `$argon2i$`, `$argon2d$`, from the `argon2` tool) or PBKDF2
  (`$pbkdf2-sha256$`, `$pbkdf2-sha512$`, from Python's passlib).
- **Sensible work factors.** Every check runs while a request waits, so the server accepts bcrypt cost 4 to 16,
  PBKDF2 10,000 to 10,000,000 iterations, and argon2 up to 256 MiB, 16 passes and 16 lanes. It warns at start-up
  about a hash weaker than bcrypt cost 10, PBKDF2-SHA256 600,000 iterations or argon2id 19 MiB with 2 passes;
  `htpasswd -B` alone uses cost 5, hence `-C 12`.
- **Refusal to start.** With Basic authentication on, the server does not start when no user is configured, or when
  an entry has the wrong form or a work factor out of range.
- **Slower guessing.** After 5 wrong passwords from one address, that address waits before its next attempt: 1
  second, doubling up to 60. A user who already logged in is not held back, but clients behind one shared address (a
  NAT gateway, a load balancer) share the wait for new logins.
- **Nothing in the logs.** The configuration endpoint never returns the users, and control plane requests are logged
  (in `retrieve`, the dashboard and the log) with their credentials masked. At `TRACE` the server also prints raw
  network traffic, headers included, to the console: do not run `TRACE` where that output is shared.

For more than a few users, keep them in a file in the format `htpasswd -B` writes, one `name:hash[:groups]` per line,
`#` for comments, and point `controlPlaneBasicAuthenticationUsersFile` at it. Users from the file and from
`controlPlaneBasicAuthenticationCredentials` are combined. Make the file readable only by the user the server runs as.

## Give each caller a role

With `controlPlaneAuthorizationEnabled`, every control plane operation needs a **role**, and
`controlPlaneScopeMapping` gives roles to the groups of Basic users, or to the scopes and groups an
[OIDC](#accept-tokens-from-your-identity-provider) token carries. The page's server maps `qa-team=mutate` and
`viewers=read`. `viewer` can list the expectations:

```bash
curl -sk -u 'viewer:look-only' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

but not remove them:

```bash status=403
curl -sk -u 'viewer:look-only' -X PUT https://localhost:1080/mockserver/clear -d '{ "path": "/inventory/42" }'
```

```text
Forbidden for control plane
```

The roles are nested: each allows everything the one before it does.

| Role | Allows |
| --- | --- |
| `read` | Every `GET`, and the `PUT`s that only read: `retrieve` (except with `extractBodiesLargerThan` or `forwardUnmatchedTo`, which change state), `verify`, `verifySequence`, `verifySLO`, `diff`, `explain`, `explainUnmatched`, `debugMismatch`, `lint`, `files/retrieve`, `files/list`, the dashboard. |
| `mutate` | Everything else: `expectation`, `clear`, `reset`, `configuration`, `chaosExperiment`, `template/test`, the LLM endpoints. |
| `admin` | The same as `mutate` today; held for future administrative operations. |

- **Closed by default.** A caller whose groups map to no role may do nothing; a blank or unknown role grants nothing.
- **Several groups:** the highest role among them wins. A user in both `viewers` and `qa-team` gets `mutate`.
- **The reason stays on the server.** A refused caller gets `403` and `Forbidden for control plane`; the log says which
  role it had and which it needed. With the audit log on, refusals are recorded with `outcome=FORBIDDEN`, the rest
  with `outcome=AUTHORIZED`.
- **It needs a known caller.** Roles come from Basic users and OIDC tokens; with neither configured there is nothing
  to authorize.

## Accept tokens from your identity provider

When your organisation already issues OpenID Connect access tokens, the server can accept those instead of
passwords. Name the issuer and the audience tokens for this server carry; the server finds the provider's signing keys
through its discovery document, `{issuer}/.well-known/openid-configuration`, unless you give their address in
`controlPlaneOidcJwksUri` (a URL or a file):

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER=https://login.example.com \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE=mock-server \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES=mocks \
  quay.io/oxidestack/mock-server:9.4.1
```

A caller then sends `Authorization: Bearer <token>`. The server checks the token's signature, issuer, audience,
expiry and scopes, and records its subject (`sub`) as the caller in the audit log. It holds the set-up to these rules,
and while one is broken it refuses every control plane request with `401`:

- At least the issuer or the audience is set; otherwise any token signed by those keys would do, whoever it was
  issued for.
- The issuer and the key address use `https://`; plain `http://` is accepted for `localhost` and loopback addresses
  only.
- Tokens carry an expiry (`exp`) and are signed with an asymmetric algorithm (RS\*, PS\*, ES\*, EdDSA); HMAC and
  unsigned tokens are refused.

A refused caller gets only `Unauthorized for control plane`; the expected issuer, audience or scopes are written to
the server's log, not to the caller. Scopes are read from the `scope` claim as a space-separated string; set
`controlPlaneOidcScopeClaim` to read another claim, such as an array in `scp`, `roles` or `groups`. Those values are
also what `controlPlaneScopeMapping` maps to roles.

The clients send a token with `withControlPlaneJWT(token)` in Java (or a `Supplier<String>`, asked again for each
request, so the token can be refreshed), `bearerToken` or `bearerTokenSupplier` in the Node client's options, and
`control_plane_bearer_token` or `control_plane_bearer_token_supplier` in Python.

## Accept JWTs signed by your own keys

Without an identity provider, sign tokens yourself and give the server the public keys as a JSON Web Key Set, a file
or a URL:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneJWTAuthenticationRequired=true \
  -Dmockserver.controlPlaneJWTAuthenticationJWKSource=/etc/mock-server/jwks.json \
  -Dmockserver.controlPlaneJWTAuthenticationExpectedAudience=mock-server \
  -Dmockserver.controlPlaneJWTAuthenticationRequiredClaims=scope \
  -Dmockserver.controlPlaneJWTAuthenticationMatchingClaims=sub=ci
```

A request needs `Authorization: Bearer <token>` with a token one of those keys signed. With the settings above, the
token must also be meant for `mock-server`, carry a `scope` claim, and have `sub` equal to `ci`. A refused request
gets `401` with the reason:

```text
Unauthorized for control plane - JWT audience rejected: [billing]
Unauthorized for control plane - Expired JWT
Unauthorized for control plane - JWT missing required claims: [scope]
Unauthorized for control plane - JWT sub claim has value bob, must be ci
```

The audience is checked only when `controlPlaneJWTAuthenticationExpectedAudience` is set. The clients send the token
as for OIDC above. To issue test tokens from a mock identity provider, see [OAuth2](oauth2.md).

## Require a client certificate

With mutual TLS on the control plane, a caller proves who it is with a client certificate signed by a CA you choose.
Give the server that CA's certificate, or a chain of them, in a PEM file:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneTLSMutualAuthenticationRequired=true \
  -Dmockserver.controlPlaneTLSMutualAuthenticationCAChain=/etc/mock-server/team-ca.pem
```

```sh nocheck
curl -sk --cert ci-runner.pem --key ci-runner.key -X PUT https://localhost:1080/mockserver/reset
```

A request with no certificate, or over plain HTTP, gets `401` with
`no client certificates found`; one with a certificate the CA did not sign gets
`no client certificates can be validated by control plane CA`. [HTTPS and TLS](tls.md#make-a-ca-and-client-certificates)
shows how to make the CA and the client certificate. The server checks only the certificate whose key the client used:

- it is signed by a CA in the chain, directly or through intermediate CA certificates the client sends after it;
  other certificates the client sends only help find that path and are never trusted on their own;
- it and every intermediate are in date;
- it is not a CA certificate, not self-signed (even when you put it in the chain), and not one of the chain's
  certificates;
- if it lists key usages, they include digital signature; if it lists extended key usages, they include client
  authentication.

Without a chain, the server trusts client certificates its own CA signed (`certificateAuthorityCertificate`, or the
one it creates with `dynamicallyCreateCertificateAuthorityCertificate`). It never trusts the CA bundled with it for
this, because that CA's private key is published and anyone could sign with it: the server does not start with
control plane mTLS on, no chain and the bundled CA as its own, nor with the bundled CA in the chain. In both cases it
prints its usage and exits. A `PUT /mockserver/configuration` that would lead there by changing the server's CA is
answered `400`, with what to set instead.

The Java client presents a certificate through its `ClientConfiguration`: set `controlPlaneTLSMutualAuthenticationRequired`,
`controlPlanePrivateKeyPath`, `controlPlaneX509CertificatePath` (the client certificate, any intermediates after it)
and `controlPlaneTLSMutualAuthenticationCAChain` (the CAs it trusts for the server's own certificate), and pass it to
`new MockServerClient(configuration, host, port)`. The Node client takes `clientCertPemFilePath` and
`clientKeyPemFilePath` in its options; the Python client `client_cert_path` and `client_key_path`.

## Control plane authentication

How the methods above combine, and what they cover:

- **mTLS, JWT and OIDC add up.** Each one that is on must pass; mTLS is checked first.
- **Basic is an alternative.** With Basic on beside any of them, a request passes with valid Basic credentials, or by
  passing every other method that is on. Scripts can use a password while services keep their tokens.
- **Fixed at start.** Every setting on this page that decides who may call or what they may do (the mTLS, JWT, OIDC
  and Basic settings, `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`) is read when the server starts.
  A `PUT /mockserver/configuration` that changes one is answered, but the value is ignored and the log says so, so
  whoever can reach the configuration endpoint cannot switch authentication off or give themselves a role:

  ```bash
  curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/configuration -d '{
    "controlPlaneBasicAuthenticationRequired": false
  }'
  ```

  ```bash status=401
  curl -sk -X PUT https://localhost:1080/mockserver/reset
  ```

- **What it covers.** Every path under `/mockserver/`: expectations, clear, reset, verify, retrieve, `bind`, `stop`,
  the dashboard and its live WebSocket, the metrics endpoint, and the MCP endpoint (`/mockserver/mcp`).
- **What it leaves open.** `/mockserver/status` and `/mockserver/ready` answer without credentials, so health checks
  need none:

  ```bash
  curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status
  ```

- **MCP sessions** are authenticated, but roles are not checked per tool: treat any authenticated MCP caller as able
  to change the server.
- **The dashboard in a browser** cannot attach a bearer token to its WebSocket: behind JWT or OIDC, serve it through
  an authenticating reverse proxy, or use Basic or mutual TLS.

## Protect the mocked paths and the proxy

The checks above guard the control plane. Two separate settings guard the rest:

- **The mocked paths.** `dataPlaneAuthenticationRequired` and the `dataPlane*` properties make every data plane
  request carry HTTP Basic credentials, a bearer token or an API key, however the server is started. DNS mocking is
  not covered. [Configuration](configuration.md) lists the properties.
- **The proxy.** With `proxyAuthenticationUsername`, `proxyAuthenticationPassword` and, optionally,
  `proxyAuthenticationRealm` set, the server answers a `CONNECT` or proxied request that lacks valid
  `Proxy-Authorization` credentials with `407 Proxy Authentication Required` and
  `Proxy-Authenticate: Basic realm="…"`. The scheme name `Basic` may be in any ASCII case with one or more spaces
  before the token; the token itself is compared exactly. A request for another host in absolute form
  (`GET http://other/…`) is refused before any expectation is matched. The `Proxy-Authorization` header is removed
  once it is checked, so it never appears in the log, in `retrieve`, in recordings or in a proxied WebSocket
  handshake.

The Java client's `withProxyConfiguration()` is something else: it sets how the client reaches the server through a
proxy of your network, and adds no authentication to the server ([Clients](clients.md)).

## Harden a shared server

Authentication is one layer. For a server others can reach:

- keep the port off networks that do not need it, or bind to loopback;
- start the server just before the tests and stop it after;
- keep browser access to the control plane to the origins that need it ([CORS](cors.md));
- require client certificates on every connection, data plane included ([HTTPS and TLS](tls.md));
- set the values below.

At start-up the server warns about each of `localBoundIP`, `attemptToProxyIfNoMatchingExpectation`,
`forwardProxyBlockPrivateNetworks` and the request parsing limits that is not set, naming the value a future major
release will default to. Each is set as an environment variable, a `-Dmockserver.<name>=` option or a line of the
properties file ([Configuration](configuration.md)).

| Setting | Value | Effect |
| --- | --- | --- |
| `localBoundIP` | `127.0.0.1` | Listens on loopback only. In a container, keep `0.0.0.0` and restrict access at the container, network or orchestrator. |
| `attemptToProxyIfNoMatchingExpectation` | `false` | A request no expectation matches gets `404` instead of being forwarded to the host it names. |
| `forwardProxyBlockPrivateNetworks` | `true` | Forwarding and proxying refuse targets that resolve to loopback, link-local, private (RFC 1918), carrier-grade NAT (`100.64.0.0/10`) or cloud metadata addresses such as `169.254.169.254`. Fixed at start. |
| `forwardProxyAllowedHosts`, `forwardProxyDeniedHosts` | `api.example.com,*.partner.example`; `10.0.0.0/8` | Forwards, proxied and replayed requests, webhooks and OpenAPI fetches by URL go only to the listed hosts, or never to the denied hosts, domains and CIDR blocks; the deny list wins. A CIDR block is also matched against the address a name resolves to when the server connects directly. Fixed at start. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `JVM`, or `CUSTOM` with `forwardProxyTLSCustomTrustX509Certificates` | Checks upstream HTTPS certificates against a standard set of trusted roots, or against your CA bundle. The default, `ANY`, trusts every certificate. |
| `tlsAllowInsecureProtocols` | `false` (the default) | Negotiates TLS 1.2 and 1.3 only. `tlsProtocols=TLSv1.3` requires 1.3. |
| `maxInitialLineLength` | `8192` | Caps the request line. The default is 64 KiB. |
| `maxHeaderSize` | `16384` | Caps the request headers, over HTTP/1.1, HTTP/2 and HTTP/3 (where the URL counts as a header), and the response headers read from an upstream. The default is 256 KiB. |
| `maxChunkSize` | `16384` | Caps one chunk of a chunked body. |
| `maxRequestBodySize`, `maxResponseBodySize` | your largest payloads | Cap the bodies. |
| `metricsEnabled` | `false` (the default) | No metrics endpoint at all. |
| `velocityDisallowClassLoading` | `true` (the default) | Velocity templates cannot load classes. |

`JVM` trusts the roots of a standard Java trust store, checked by this server's own TLS library
([divergences](../divergences.md)). Response templates are written in Velocity or Mustache; a JavaScript template
does not run, so the `javascript*` settings have no effect ([Response templates](response-templates.md)).

### Securing the metrics scrape endpoint

`/mockserver/metrics` is off unless `metricsEnabled` is on; then it is part of the control plane, and once
authentication is on the scraper needs credentials like any other caller. With authentication off, anyone who can
reach the port can read its labels: the hosts the server forwards to (`upstream_host`, the host only, at most 500
distinct values, the rest as `_other`), and, with [LLM response mocking](llm-response-mocking.md), the provider and
model of the token and cost series. To keep it closed, leave it off, admit only your scraper at the network (a
firewall rule, a Kubernetes `NetworkPolicy`), or push the metrics instead with OpenTelemetry (`otelMetricsEnabled`) or
Prometheus remote write (`prometheusRemoteWriteEnabled`), which need no endpoint ([Observability](observability.md)).

```bash status=404
curl -sk -o /dev/null -u 'ci:tea-for-two' https://localhost:1080/mockserver/metrics
```

## Reference

Every setting is read at start only. The environment variable is the property's name in upper case with `_` between
words, prefixed `MOCKSERVER_`, except where the table names it.

| Property | Default | Meaning |
| --- | --- | --- |
| `controlPlaneBasicAuthenticationRequired` | `false` | Accept Basic credentials on the control plane. |
| `controlPlaneBasicAuthenticationCredentials` | blank | Users, `name:hash[:groups]`, separated by `;` or new lines. Never returned by the configuration endpoint. |
| `controlPlaneBasicAuthenticationUsersFile` | blank | A file of users in the same format, combined with the above. |
| `controlPlaneBasicAuthenticationAllowInsecure` | `false` | Accept Basic credentials over plain HTTP. For tests on a private network only; the server warns at start. Behind a proxy that ends TLS, have it connect to the server over HTTPS instead. |
| `controlPlaneAuthorizationEnabled` | `false` | Require a role for every control plane operation. |
| `controlPlaneScopeMapping` | blank | `group=role` pairs, comma-separated: `platform-admins=admin,qa-team=mutate,viewers=read`. |
| `controlPlaneOidcAuthenticationRequired` | `false` | Require an OIDC access token. |
| `controlPlaneOidcIssuer` | blank | The required `iss`; also where the keys are discovered. |
| `controlPlaneOidcJwksUri` | blank | The provider's keys, a URL or a file; discovered from the issuer when blank. |
| `controlPlaneOidcAudience` | blank | The required `aud`. |
| `controlPlaneOidcRequiredScopes` | blank | Scopes a token must all carry, comma-separated. |
| `controlPlaneOidcScopeClaim` | `scope` | The claim holding the scopes: a space-separated string, or an array. |
| `controlPlaneJWTAuthenticationRequired` | `false` | Require a JWT signed by a key of the JWK source. |
| `controlPlaneJWTAuthenticationJWKSource` | blank | The JSON Web Key Set, a file or a URL. |
| `controlPlaneJWTAuthenticationExpectedAudience` | blank | The required `aud`; not checked when blank. |
| `controlPlaneJWTAuthenticationRequiredClaims` | blank | Claims that must be present, comma-separated: `scope,sub`. |
| `controlPlaneJWTAuthenticationMatchingClaims` | blank | Claims that must have a value, `name=value` comma-separated: `sub=ci,scope=internal`. |
| `controlPlaneTLSMutualAuthenticationRequired` | `false` | Require a client certificate on control plane requests. |
| `controlPlaneTLSMutualAuthenticationCAChain` | blank | The CAs that sign client certificates, PEM. Environment variable `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`. |
| `controlPlanePrivateKeyPath` | blank | For the Java client: the key it presents. Environment variable `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`. |
| `controlPlaneX509CertificatePath` | blank | For the Java client: the certificate it presents, intermediates after it. Environment variable `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`. |

In a JVM that runs the Java client, `controlPlaneTLSMutualAuthenticationCAChain` is also the only set of CAs the
client trusts for the server's certificate, so it must include the CA that signed that certificate. Where the client
and a launcher that starts the server share the property in one JVM, give the server a CA of its own
(`certificateAuthorityCertificate`, `certificateAuthorityPrivateKey`) and put it in the chain.

## Where to go next

| To | Read |
| --- | --- |
| make the CA and client certificates, and serve HTTPS | [HTTPS and TLS](tls.md) |
| choose which web pages may call the control plane | [CORS](cors.md) |
| mock the identity provider that issues your tokens | [OAuth2](oauth2.md) |
| record who called the control plane, in an audit log | [Configuration](configuration.md) |
