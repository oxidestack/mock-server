# Mock an OpenID Connect provider

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/oidc-provider.md) · [中文](../i18n/zh/guide/oidc-provider.md) · [Español](../i18n/es/guide/oidc-provider.md)
<!-- languages:end -->
Code that logs users in or checks bearer tokens needs an identity provider to talk to. One request,
`PUT /mockserver/oidc`, turns mock-server into one: it publishes a discovery document and a signing key, and answers
the authorization, token, userinfo, introspection, revocation, logout and device endpoints. The tokens it issues are
signed with the key it publishes, so a library that verifies them against the discovery document accepts them as it
would a real provider's.

Use it to test an application that signs users in with OpenID Connect, an API that validates access tokens, or a
command-line tool that uses the device flow; and to test how they handle a token that is expired, from the wrong
issuer, or carries a broken signature. To write the provider's answers yourself, one expectation at a time, see
[OAuth2](oauth2.md).

```mermaid
sequenceDiagram
    accTitle: An application signs a user in against the mock provider
    accDescr: The application reads discovery, sends the browser to authorize, then trades the code for tokens.
    participant B as Browser
    participant A as Your application
    participant M as mock-server
    A->>M: GET /.well-known/openid-configuration
    M-->>A: the endpoints and the issuer
    A->>B: 302 to /authorize
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 to the redirect_uri with code and state
    B->>A: GET /callback?code=...&state=...
    A->>M: POST /token (code, code_verifier)
    M-->>A: id_token, access_token, refresh_token
    A->>M: GET /.well-known/jwks.json
    M-->>A: the public key that verifies them
```

The examples on this page mock the provider of a web shop: its web application, `shop-web`, signs in the customer
Ada and calls the shop's orders API, `orders-api`, with her access token.

## Create the provider

Send the provider's configuration. Every field is optional: an empty body (`{}`) gives a provider with the defaults
of the [Configuration](#configuration) table. This one names the client, the API the access tokens are for, the
user, and the claims her tokens carry:

<!-- tabs -->

**Java**

```java
import java.util.List;
import java.util.Map;

import org.mockserver.client.MockServerClient;
import org.mockserver.oidc.OidcProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.mockOpenIdProvider(
    new OidcProviderConfiguration()
        .setClientId("shop-web")
        .setAudience("orders-api")
        .setSubject("ada")
        .setScopes(List.of("openid", "profile", "email", "orders:read"))
        .setAdditionalClaims(Map.of(
            "name", "Ada Lovelace",
            "email", "ada@example.com",
            "email_verified", true
        ))
);
```

**JavaScript**

```javascript
// mockserver-client has no call for the provider: send the configuration over HTTP
await fetch('http://localhost:1080/mockserver/oidc', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    clientId: 'shop-web',
    audience: 'orders-api',
    subject: 'ada',
    scopes: ['openid', 'profile', 'email', 'orders:read'],
    additionalClaims: { name: 'Ada Lovelace', email: 'ada@example.com', email_verified: true },
  }),
});
```

**Python**

```python
import requests

# the Python client has no call for the provider: send the configuration over HTTP
requests.put(
    "http://localhost:1080/mockserver/oidc",
    json={
        "clientId": "shop-web",
        "audience": "orders-api",
        "subject": "ada",
        "scopes": ["openid", "profile", "email", "orders:read"],
        "additionalClaims": {"name": "Ada Lovelace", "email": "ada@example.com", "email_verified": True},
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "email_verified": true
  }
}'
```

<!-- /tabs -->

The server answers `201 Created` with the nine expectations it added; the Java client returns them as an
`Expectation[]`. Each has a fixed `id`, by which you can find it in the [dashboard](dashboard.md) or clear it
([Clearing and resetting](clearing-and-resetting.md)):

| Expectation `id` | Request | What it answers |
| --- | --- | --- |
| `oidc.discovery` | `GET /.well-known/openid-configuration` | the discovery document |
| `oidc.jwks` | `GET /.well-known/jwks.json` | the public signing key, as a JWK set |
| `oidc.authorize` | `GET /authorize` | a redirect carrying an authorization code |
| `oidc.token` | `POST /token` | tokens, for every grant below |
| `oidc.userinfo` | `GET /userinfo` | the user's claims, for a valid access token |
| `oidc.introspect` | `POST /introspect` | whether a token is active, and its claims |
| `oidc.revoke` | `POST /revoke` | `200`, and the token is no longer active |
| `oidc.logout` | `GET /logout` | the end of the session |
| `oidc.deviceAuthorization` | `POST /device_authorization` | a device code and a user code |

The paths of all but discovery and logout can be changed ([Configuration](#configuration)); the discovery document
always names the ones in use.

## Point your application at it

Give your application the provider's **issuer**, `http://localhost:1080`. A library that supports discovery reads
everything else from the discovery document:

```bash
curl -s http://localhost:1080/.well-known/openid-configuration
```

```text
{
  "issuer" : "http://localhost:1080",
  "authorization_endpoint" : "http://localhost:1080/authorize",
  "token_endpoint" : "http://localhost:1080/token",
  "userinfo_endpoint" : "http://localhost:1080/userinfo",
  "jwks_uri" : "http://localhost:1080/.well-known/jwks.json",
  "introspection_endpoint" : "http://localhost:1080/introspect",
  "revocation_endpoint" : "http://localhost:1080/revoke",
  "end_session_endpoint" : "http://localhost:1080/logout",
  "device_authorization_endpoint" : "http://localhost:1080/device_authorization",
  "response_types_supported" : [ "code" ],
  "response_modes_supported" : [ "query" ],
  "grant_types_supported" : [ "authorization_code", "client_credentials", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code" ],
  "code_challenge_methods_supported" : [ "S256", "plain" ],
  "token_endpoint_auth_methods_supported" : [ "client_secret_basic", "client_secret_post", "none" ],
  "id_token_signing_alg_values_supported" : [ "RS256" ],
  "scopes_supported" : [ "openid", "profile", "email", "orders:read" ],
  "subject_types_supported" : [ "public" ],
  "claims_supported" : [ "iss", "sub", "aud", "exp", "iat", "nbf", "nonce", "at_hash", "name", "preferred_username", "email", "email_verified", "scope" ]
}
```

The issuer is the address the request came to: a provider on a port Docker or Testcontainers picked advertises that
port, which is the one your application used. Libraries such as Spring Security refuse a discovery document whose
issuer is not the address they fetched it from, so leave `issuer` unset unless your application expects a fixed one
([The issuer](#the-issuer)).

A Spring Boot resource server needs only the issuer; it fetches the key from `jwks_uri` and verifies every access
token with it:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: http://localhost:1080
          audiences: orders-api
```

## Get a token for a service

A service that calls the orders API on its own behalf uses the client credentials grant. Ask for a scope, and the
access token carries it:

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials&scope=orders:read'
```

```text
{
  "access_token" : "eyJraWQiOiI0ZjM1...",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "scope" : "orders:read"
}
```

There is no `id_token`, because the scope does not include `openid`. The access token is a JWT; decode its payload to
see the claims an API checks:

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials&scope=orders:read' \
  | jq -r .access_token \
  | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson'
```

```text
{
  "iss": "http://localhost:1080",
  "sub": "ada",
  "aud": "orders-api",
  "iat": 1796162321,
  "nbf": 1796162321,
  "exp": 1796165921,
  "scope": "orders:read",
  "client_id": "shop-web",
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "email_verified": true
}
```

A request with no `scope` gets the provider's `scopes`, all four here. A request with any other `grant_type`, or
none, is answered the same way: the token endpoint checks only the authorization code and device code grants.

## Sign a user in

A web application signs a user in with the authorization code grant, as the diagram at the top of the page shows.
The browser's visit to `/authorize` needs no login page: the server answers at once with a redirect to the
`redirect_uri`, carrying a new code and the `state` it was given. The code is the one to exchange at `/token`.

This block plays both the browser and the application. It uses PKCE with the `S256` method; the verifier and its
challenge are the example pair of RFC 7636:

```bash
VERIFIER=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
CHALLENGE=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM

# the browser: GET /authorize, and read the code off the redirect
LOCATION=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:1080/authorize?response_type=code\
&client_id=shop-web&redirect_uri=http://localhost:3000/callback&scope=openid%20email\
&state=st-81&nonce=nc-27&code_challenge=$CHALLENGE&code_challenge_method=S256")
echo "$LOCATION"
CODE=$(echo "$LOCATION" | sed 's/.*code=\([^&]*\).*/\1/')

# the application: exchange the code, and decode the id_token
curl -s -X POST http://localhost:1080/token \
  -d "grant_type=authorization_code&code=$CODE&redirect_uri=http://localhost:3000/callback&code_verifier=$VERIFIER" \
  | jq -r .id_token \
  | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson'
```

```text
http://localhost:3000/callback?code=mock-auth-code-3c11f6d3-cc01-4642-8433-9be548866cfb&state=st-81
{
  "iss": "http://localhost:1080",
  "sub": "ada",
  "aud": "shop-web",
  "iat": 1796162327,
  "nbf": 1796162327,
  "exp": 1796165927,
  "nonce": "nc-27",
  "at_hash": "eS6mSH1CqFK_I0ynvoTwkw",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada Lovelace"
}
```

The `id_token` is for the client, `shop-web`, and carries the `nonce` the authorization request sent; `at_hash`
binds it to the access token issued with it. The response also has an `access_token` for `orders-api` and a
`refresh_token`.

The token endpoint holds the exchange to the rules a real provider applies, so a mistake in your application's flow
fails here too. Each answers `400` with `invalid_grant`:

- a code that is unknown, already exchanged, or older than 60 seconds;
- a `redirect_uri` other than the one the authorization request sent;
- a missing `code_verifier` when the authorization request sent a `code_challenge`, or one that does not match it
  (`plain` compares the two as they are; `S256`, the method when none is named, compares the challenge with the
  verifier's SHA-256 hash).

`/authorize` itself answers `400` when `redirect_uri` is missing, and redirects with
`error=unsupported_response_type` when `response_type` is anything but `code`.

### Refresh the tokens

The authorization code and device grants return a `refresh_token`. Exchange one for fresh tokens with the
`refresh_token` grant; the answer carries a new refresh token. The server does not look the refresh token up, so any
value is accepted:

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=refresh_token&refresh_token=mock-refresh-0d7479be'
```

## Sign a device in

A television or a command-line tool without a browser uses the device authorization grant (RFC 8628). It asks for a
device code, shows the user the `user_code` and `verification_uri`, and polls the token endpoint until the user has
approved it. There is no approval page: the provider's `deviceCodePendingPolls` says how many polls are answered
`authorization_pending` before the device is approved. Create a provider that makes the device wait two polls:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-tv",
  "subject": "ada",
  "deviceCodePendingPolls": 2
}'
```

Then start the flow and poll three times:

```bash status=200,400,400,200
DEVICE_CODE=$(curl -s -X POST http://localhost:1080/device_authorization -d 'scope=openid profile' \
  | jq -r .device_code)

for poll in 1 2 3; do
  curl -s -X POST http://localhost:1080/token \
    -d "grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=$DEVICE_CODE" \
    | jq -c '{error, scope}'
done
```

```text
{"error":"authorization_pending","scope":null}
{"error":"authorization_pending","scope":null}
{"error":null,"scope":"openid profile"}
```

The device authorization response looks like this; the user code is eight letters from an alphabet without vowels,
in two groups of four:

```text
{
  "device_code" : "mock-device-code-02a71247-a7cd-44fb-9917-a4589b49f701",
  "user_code" : "NMVS-HZNX",
  "verification_uri" : "http://localhost:1080/device",
  "verification_uri_complete" : "http://localhost:1080/device?user_code=NMVS-HZNX",
  "expires_in" : 300,
  "interval" : 5
}
```

The server serves nothing at `/device`: the URI is there for your tool to show. With the default
`deviceCodePendingPolls` of `0`, the first poll gets the tokens. A device code gives tokens once; after that, and
300 seconds after it was issued, the token endpoint answers `400` with `expired_token`. The server does not hold a
device to `interval`: it answers every poll at once.

## Check, revoke and log out

The provider also answers the calls a resource server or an application makes about a token it holds. Create the
web shop's provider again, which replaces the device example's:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": { "name": "Ada Lovelace", "email": "ada@example.com", "email_verified": true }
}'
```

Then take a token through userinfo, introspection and revocation:

```bash status=200,200,200,200,200,401
TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)

# userinfo: the user's claims, for a valid bearer token
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"

# introspection (RFC 7662): active, with the token's claims
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, aud}'

# revocation (RFC 7009), then both again
curl -s -X POST http://localhost:1080/revoke -d "token=$TOKEN"
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"
```

```text
{
  "sub" : "ada",
  "name" : "Ada Lovelace",
  "email" : "ada@example.com",
  "email_verified" : true
}
{"active":true,"sub":"ada","aud":"orders-api"}
{"active":false}
{"error":"invalid_token"}
```

- **`/userinfo`** answers the token's `sub` and every additional claim. Without an `Authorization: Bearer` header it
  answers `401` with `WWW-Authenticate: Bearer`; with a token that is not active, `401` with
  `WWW-Authenticate: Bearer error="invalid_token", ...` and `{"error":"invalid_token"}`.
- **`/introspect`** checks the token it is given: an opaque token is looked up, a JWT is verified against the
  provider's key and its `exp`, `nbf` and `iat` (with 60 seconds' leeway). An active token answers `active: true` and
  its claims; any other (unknown, expired, revoked, tampered with, signed by another key) answers only
  `{"active": false}`. A request without `token` answers `400` with `invalid_request`.
- **`/revoke`** answers `200` with an empty body, whatever the token, and from then on the token is not active.

`/logout` ends a session. With a `post_logout_redirect_uri` it redirects there, adding the `state` it was given;
without one it answers `200` with a short HTML page:

```bash
curl -s -i 'http://localhost:1080/logout?post_logout_redirect_uri=http://localhost:3000/&state=st-90' | head -2
```

```text
HTTP/1.1 302 Found
location: http://localhost:3000/?state=st-90
```

## Require client authentication

By default the token endpoint answers anyone. Set `enforceClientAuthentication` to make it check the client's
credentials, `clientId` and `clientSecret`, sent either way OAuth 2.0 allows: an `Authorization: Basic` header
(`client_secret_basic`) or the `client_id` and `client_secret` form parameters (`client_secret_post`):

<!-- tabs -->

**Java**

```java
mockServer.mockOpenIdProvider(
    new OidcProviderConfiguration()
        .setClientId("shop-web")
        .setClientSecret("shop-web-secret")
        .setEnforceClientAuthentication(true)
);
```

**JavaScript**

```javascript
await fetch('http://localhost:1080/mockserver/oidc', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    clientId: 'shop-web',
    clientSecret: 'shop-web-secret',
    enforceClientAuthentication: true,
  }),
});
```

**Python**

```python
requests.put(
    "http://localhost:1080/mockserver/oidc",
    json={"clientId": "shop-web", "clientSecret": "shop-web-secret", "enforceClientAuthentication": True},
).raise_for_status()
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "clientSecret": "shop-web-secret",
  "enforceClientAuthentication": true
}'
```

<!-- /tabs -->

The first request below authenticates with a Basic header, the second with form parameters; the third sends no
credentials:

```bash status=200,200,401
curl -s -o /dev/null -u shop-web:shop-web-secret -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
curl -s -o /dev/null -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=shop-web&client_secret=shop-web-secret'
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
```

```text
{"error":"invalid_client","error_description":"client authentication failed"}
```

Missing or wrong credentials get `401` with that body and a `WWW-Authenticate: Basic` header. Without
`clientSecret` in the configuration the secret is `mock-client-secret`.

## Issue opaque access tokens

Some providers issue access tokens that are references, not JWTs, and APIs learn about them only by introspection.
Set `opaqueAccessToken` to issue such tokens; the `id_token` stays a signed JWT:

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"opaqueAccessToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
echo "$TOKEN"
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, scope}'
```

```text
mock-opaque-b747d550-4026-4a80-a2bb-7e6d83032bcf
{"active":true,"sub":"mock-user","scope":"openid profile email"}
```

An opaque token is active until it expires, is revoked, or the server is reset. Such a provider introspects only its
opaque tokens: a JWT is not active there.

## Test the failure paths

Three settings make the provider issue tokens your code must refuse, so you can test that it does. Each applies to
every token the provider issues:

| Setting | What the tokens get wrong |
| --- | --- |
| `issueExpiredToken` | `exp` is an hour in the past |
| `wrongIssuer` | `iss` is the issuer with `/wrong` appended, so it does not match the discovery document |
| `tamperedSignature` | the signature's first character is changed, so it does not verify against the JWKS (an opaque access token is left as it is) |

The API under test should answer `401` to each of these tokens. The provider itself does not accept an expired one:

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"issueExpiredToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
```

```text
{"active":false}
```

To make one test's tokens fail and the next test's pass, create the provider again with the setting changed; the
next section says what that replaces.

## How the provider works

### One provider at a time

Each `PUT /mockserver/oidc` adds its nine expectations under the same fixed ids, so a second call replaces the first
provider's expectations, and the discovery document describes the newest provider. Codes, device codes, opaque tokens
and revocations stay in the server until a [reset](clearing-and-resetting.md), which also removes the provider and its
expectations; after it, `/.well-known/openid-configuration` answers `404`. The server holds at most 10,000 codes,
device codes, opaque tokens and revocations of each kind, dropping the oldest first.

### The signing key

Without key material the server generates a key pair for the `signingAlgorithm` on every call, with a random key id
(`kid`). A client that cached the JWKS from an earlier provider then meets a key it does not know. To keep the same
key across calls and server restarts, supply it, with a fixed `keyId`:

- `jwkJson`: a private JWK, RSA or EC, as a JSON string. Its `kid` is used when `keyId` is not set.
- `privateKeyPem`: a PEM private key; with `certificatePem`, the published key is the certificate's. An EC key, or an
  RSA key without its CRT parameters, needs the certificate.

The key must suit the algorithm: an RSA key for `RS256`, `RS384` and `RS512`, an EC key on the matching curve for
`ES256` (P-256), `ES384` (P-384) and `ES512` (P-521). A key of the other kind, a public-only JWK or another algorithm
(`HS256`) is refused with `400` and a message that says why.

### The issuer

When `issuer` is not set, every endpoint that names it (the discovery document, the `iss` of each token, the
verification URI of a device code) builds it from the request: `https` behind a proxy that sends
`X-Forwarded-Proto: https` or when the request came over TLS, otherwise `http`; then the request's `Host` header.
With no `Host` header it is `http://localhost:1080`. A set `issuer` is used as it is, without a trailing `/`.

### What the tokens carry

| Claim | Access token | ID token |
| --- | --- | --- |
| `iss` | the issuer | the issuer |
| `sub` | `subject` | `subject` |
| `aud` | `audience` | `clientId` |
| `iat`, `nbf` | the time of issue | the time of issue |
| `exp` | `iat` plus `tokenExpirySeconds` | the same |
| `scope` | the scope granted | — |
| `client_id` | `clientId` | — |
| `nonce` | — | the authorization request's `nonce`, when it sent one |
| `at_hash` | — | the left half of the access token's hash (SHA-256, -384 or -512, as the algorithm) |
| every `additionalClaims` entry | yes | yes |

An ID token is issued only when the granted scope includes `openid`. The scope granted is the one the request asked
for (the `scope` form parameter, or the authorization or device request's), else the provider's `scopes`. The token
response carries `token_type` `Bearer`, `expires_in`, `scope`, and for the authorization code, device code and
refresh token grants a `refresh_token`. Token responses carry `cache-control: no-store`.

## Configuration

The body of `PUT /mockserver/oidc`; every field is optional. The [API reference](api.md) has the schema.

| Field | Default | Meaning |
| --- | --- | --- |
| `issuer` | from the request | the issuer URL ([The issuer](#the-issuer)) |
| `subject` | `mock-user` | the user: `sub` in tokens and userinfo |
| `clientId` | `mock-client` | the client: `aud` of the ID token, `client_id` of the access token |
| `clientSecret` | `mock-client-secret` | the secret `enforceClientAuthentication` checks |
| `audience` | `mock-audience` | `aud` of the access token |
| `scopes` | `["openid", "profile", "email"]` | the scope granted when a request names none; also `scopes_supported` |
| `tokenExpirySeconds` | `3600` | the tokens' lifetime: `expires_in`, and `exp` after `iat` |
| `additionalClaims` | none | claims added to both tokens and to userinfo |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` or `ES512` |
| `jwkJson` | generated | the signing key as a private JWK ([The signing key](#the-signing-key)) |
| `privateKeyPem`, `certificatePem` | generated | the signing key as PEM, and its certificate |
| `keyId` | the JWK's `kid`, else random | the `kid` of the key and of every token |
| `jwksPath` | `/.well-known/jwks.json` | the JWKS endpoint's path |
| `authorizePath` | `/authorize` | the authorization endpoint's path |
| `tokenPath` | `/token` | the token endpoint's path |
| `userinfoPath` | `/userinfo` | the userinfo endpoint's path |
| `introspectPath` | `/introspect` | the introspection endpoint's path |
| `revokePath` | `/revoke` | the revocation endpoint's path |
| `deviceAuthorizationPath` | `/device_authorization` | the device authorization endpoint's path |
| `deviceCodePendingPolls` | `0` | polls answered `authorization_pending` before a device is approved |
| `enforceClientAuthentication` | `false` | check the client's credentials at the token endpoint |
| `opaqueAccessToken` | `false` | issue access tokens that are references, checked by introspection |
| `issueExpiredToken` | `false` | issue tokens whose `exp` has passed |
| `wrongIssuer` | `false` | issue tokens whose `iss` does not match the discovery document |
| `tamperedSignature` | `false` | issue tokens whose signature does not verify |

## Errors the endpoints answer

| Endpoint | When | Status | Body or header |
| --- | --- | --- | --- |
| `PUT /mockserver/oidc` | an unknown `signingAlgorithm`, or a key that cannot be read or does not suit it | `400` | the reason, as text |
| `/authorize` | no `redirect_uri` | `400` | `invalid_request` |
| `/authorize` | `response_type` other than `code` | `302` | `error=unsupported_response_type` on the redirect |
| `/token` | client authentication enforced and failed | `401` | `invalid_client`, `WWW-Authenticate: Basic` |
| `/token` | a bad code, `redirect_uri` or PKCE verifier | `400` | `invalid_grant` |
| `/token` | a device not yet approved | `400` | `authorization_pending` |
| `/token` | a device code unknown, used or expired | `400` | `expired_token` |
| `/userinfo` | no bearer token | `401` | `WWW-Authenticate: Bearer` |
| `/userinfo` | a token that is not active | `401` | `invalid_token` |
| `/introspect` | no `token` parameter | `400` | `invalid_request` |

## Where to go next

| To | Read |
| --- | --- |
| write the provider's answers yourself, or mock a provider's single endpoint | [OAuth2](oauth2.md) |
| mock a SAML identity provider instead | [SAML](saml.md) |
| start a server for each test run, on a port Docker picks | [Testcontainers](testcontainers.md) |
| create the provider from the dashboard | [Dashboard](dashboard.md) |
