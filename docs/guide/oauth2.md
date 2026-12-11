# Mocking OAuth2 flows

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/oauth2.md) · [中文](../i18n/zh/guide/oauth2.md) · [Español](../i18n/es/guide/oauth2.md)
<!-- languages:end -->

Code that calls an OAuth2-protected API first asks an authorization server for an access token, then sends that token
with every call. This page mocks both sides with ordinary expectations, so your tests decide which token is issued,
which calls it opens, and when it expires or is refused.

Expectations give you every token, claim and error by hand, which is what a test of the unhappy paths needs. When the
code under test fetches a discovery document and checks token signatures against a key set, the
[built-in OpenID Connect provider](oidc-provider.md) is the shorter path: one call stands up the whole provider, with
tokens signed by a key it publishes.

```mermaid
sequenceDiagram
    accTitle: A service gets a token, then calls the API with it
    accDescr: Both the authorization server and the inventory API are expectations on the same mock-server.
    participant C as Code under test
    participant M as mock-server
    C->>M: POST /oauth/token (client credentials)
    M-->>C: 200, access_token wh-token-1
    C->>M: GET /inventory/42, Authorization: Bearer wh-token-1
    M-->>C: 200, the stock level
```

The examples follow a warehouse. A background service, `warehouse-sync`, reads stock levels from the inventory API,
`GET /inventory/42`, with a token it gets for itself. A web app, `warehouse-web`, signs staff in and acts on their
behalf. The authorization server and the API both live on the server from [Getting started](getting-started.md), at
`localhost:1080`; point the code's token URL and API base URL there.

## Get a token for a service

A service with no user behind it uses the **client credentials** grant: it posts its own `client_id` and
`client_secret` to the token endpoint as a form and gets an access token back. Match the form with a
`PARAMETERS` body matcher and answer with the token:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import static org.mockserver.model.Parameter.param;
import static org.mockserver.model.ParameterBody.params;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/oauth/token")
            .withBody(params(
                param("grant_type", "client_credentials"),
                param("client_id", "warehouse-sync"),
                param("client_secret", "s3cret")
            ))
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "no-store")
            .withBody(json("{\"access_token\": \"wh-token-1\", \"token_type\": \"Bearer\", "
                + "\"expires_in\": 3600, \"scope\": \"inventory:read inventory:write\"}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/oauth/token',
    body: {
      type: 'PARAMETERS',
      parameters: {
        grant_type: ['client_credentials'],
        client_id: ['warehouse-sync'],
        client_secret: ['s3cret'],
      },
    },
  },
  httpResponse: {
    statusCode: 200,
    headers: { 'Cache-Control': ['no-store'] },
    body: {
      access_token: 'wh-token-1',
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'inventory:read inventory:write',
    },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="POST",
        path="/oauth/token",
        body={
            "type": "PARAMETERS",
            "parameters": {
                "grant_type": ["client_credentials"],
                "client_id": ["warehouse-sync"],
                "client_secret": ["s3cret"],
            },
        },
    )
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["no-store"]},
        body={
            "access_token": "wh-token-1",
            "token_type": "Bearer",
            "expires_in": 3600,
            "scope": "inventory:read inventory:write",
        },
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["client_credentials"],
        "client_id": ["warehouse-sync"],
        "client_secret": ["s3cret"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["no-store"] },
    "body": {
      "access_token": "wh-token-1",
      "token_type": "Bearer",
      "expires_in": 3600,
      "scope": "inventory:read inventory:write"
    }
  }
}'
```

<!-- /tabs -->

The token request the service sends now gets the token:

```bash
curl -i -X POST http://localhost:1080/oauth/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret'
```

```text
HTTP/1.1 200 OK
Cache-Control: no-store
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 131

{
  "access_token" : "wh-token-1",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "scope" : "inventory:read inventory:write"
}
```

A response body given as a JSON object is sent as JSON, with `Content-Type: application/json; charset=utf-8` added.
The form matcher reads the body as URL-encoded form fields, decodes them, and needs each listed field to be there
with a matching value; their order and any other fields do not matter, nor does the request's `Content-Type`. A
request without `client_secret`, or with another secret, does not match, and the server answers it `404`.

### When the client sends its credentials in a header

Many OAuth2 libraries send the client's credentials as HTTP Basic authentication, `Authorization: Basic` followed by
`client_id:client_secret` in Base64, and post only the grant type. Match that header instead of the form fields:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] },
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["client_credentials"] }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "access_token": "wh-token-1", "token_type": "Bearer", "expires_in": 3600 }
  }
}'
```

`d2FyZWhvdXNlLXN5bmM6czNjcmV0` is `warehouse-sync:s3cret` in Base64 (`printf 'warehouse-sync:s3cret' | base64`), so
`curl -u` sends exactly that header:

```bash
curl -i -u warehouse-sync:s3cret -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

### Answer a request for a narrower scope

A client that asks for less than everything sends a `scope` field. Its request also matches the first expectation,
whose matcher does not mention `scope`, so give the narrower answer a higher `priority`: the server takes the
matching expectation with the highest priority.

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["client_credentials"],
        "scope": ["inventory:read"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "access_token": "wh-read-token",
      "token_type": "Bearer",
      "expires_in": 3600,
      "scope": "inventory:read"
    }
  },
  "priority": 10
}'
```

```bash
curl -s -X POST http://localhost:1080/oauth/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory%3Aread'
```

The answer is `wh-read-token`. A scope of several values is one field, the values separated by spaces
(`"scope": ["inventory:read inventory:write"]`); a form sends the space as `+` or `%20`, and either matches.

## Protect the API with the token

The API's expectations decide which tokens open it. Three of them cover what most tests need: the right token gets
the stock level, a request with no `Authorization` header gets `401`, and a request with any other credentials gets
`401` with `error="invalid_token"`.

```mermaid
flowchart TD
    accTitle: How the inventory API's expectations answer a GET
    R[GET /inventory/42] --> H{Authorization header?}
    H -->|none| U[401, no token]
    H -->|Bearer wh-token-1| OK[200, the stock level]
    H -->|anything else| I[401, invalid_token]
```

```bash status=201,201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wh-token-1"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "sku": "42", "inStock": 3 }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory/.*",
    "headers": { "!Authorization": [".*"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Bearer realm=\"inventory\""] }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/.*",
    "headers": { "Authorization": ["!Bearer wh-token-1"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Bearer realm=\"inventory\", error=\"invalid_token\""] }
  }
}'
```

With the token, without a header, and with another token:

```bash status=200,401,401
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wh-token-1'
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer stolen-token'
```

A `!` negates what follows it. On a header's name, `"!Authorization": [".*"]` matches a request that has no
`Authorization` header. On a value, `["!Bearer wh-token-1"]` matches a request whose `Authorization` header holds
anything else. To open the API to any bearer token instead of one, match the value with a regular expression,
`["Bearer .+"]`.

> [!WARNING]
> `"!Authorization": ["Bearer .+"]` does not mean "no bearer token". It negates the name only, so it matches a request
> that has some *other* header whose value matches `Bearer .+`; a request with no `Authorization` header, or with
> `Basic` credentials, does not match it. Use the two forms above.

### Answer by what the token allows

A token that is a JWT carries its scopes and subject as claims. The `jwt` matcher reads the token from the
`Authorization` header, after the `Bearer ` prefix, and matches its claims, each an exact value or a regular
expression. Here a token whose `scope` claim includes `inventory:write` may update item 42, and any other bearer token
gets `403` with `error="insufficient_scope"`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.Jwt.jwt;

mockServer
    .when(
        request()
            .withMethod("PUT")
            .withPath("/inventory/42")
            .withJwt(jwt().withClaim("scope", ".*inventory:write.*"))
    )
    .withPriority(10)
    .respond(response().withStatusCode(204));

mockServer
    .when(
        request()
            .withMethod("PUT")
            .withPath("/inventory/42")
            .withHeader("Authorization", "Bearer .+")
    )
    .respond(
        response()
            .withStatusCode(403)
            .withHeader("WWW-Authenticate",
                "Bearer error=\"insufficient_scope\", scope=\"inventory:write\"")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: {
      method: 'PUT',
      path: '/inventory/42',
      jwt: { claims: { scope: '.*inventory:write.*' } },
    },
    httpResponse: { statusCode: 204 },
    priority: 10,
  },
  {
    httpRequest: {
      method: 'PUT',
      path: '/inventory/42',
      headers: { Authorization: ['Bearer .+'] },
    },
    httpResponse: {
      statusCode: 403,
      headers: {
        'WWW-Authenticate': ['Bearer error="insufficient_scope", scope="inventory:write"'],
      },
    },
  },
]);
```

**Python**

```python
from mockserver import Jwt

mock_server.when(
    HttpRequest(
        method="PUT",
        path="/inventory/42",
        jwt=Jwt(claims={"scope": ".*inventory:write.*"}),
    ),
    priority=10,
).respond(HttpResponse(status_code=204))

mock_server.when(
    HttpRequest(
        method="PUT",
        path="/inventory/42",
        headers={"Authorization": ["Bearer .+"]},
    )
).respond(
    HttpResponse(
        status_code=403,
        headers={
            "WWW-Authenticate": ['Bearer error="insufficient_scope", scope="inventory:write"']
        },
    )
)
```

**REST API**

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "PUT",
    "path": "/inventory/42",
    "jwt": { "claims": { "scope": ".*inventory:write.*" } }
  },
  "httpResponse": { "statusCode": 204 },
  "priority": 10
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "PUT",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer .+"] }
  },
  "httpResponse": {
    "statusCode": 403,
    "headers": {
      "WWW-Authenticate": ["Bearer error=\"insufficient_scope\", scope=\"inventory:write\""]
    }
  }
}'
```

<!-- /tabs -->

Two unsigned test tokens show it: the first carries `"scope": "inventory:read inventory:write"`, the second
`"scope": "inventory:read"`.

```bash status=204,403
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtYW5hZ2VyLTIiLCJzY29wZSI6ImludmVudG9yeTpyZWFkIGludmVudG9yeTp3cml0ZSJ9.c2ln'
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwaWNrZXItNyIsInNjb3BlIjoiaW52ZW50b3J5OnJlYWQifQ.c2ln'
```

The matcher does not check the token's signature: it routes requests in a test, it does not authenticate them. A
request with no token, or with one that is not a JWT, does not match it. Besides `claims`, it matches `issuer` (the
`iss` claim), `audience` (`aud`) and `algorithm` (the header's `alg`), and reads another header or scheme with
`header` and `scheme`; [Creating expectations](creating-expectations.md) has the whole matcher.

## Sign a user in with the authorization code flow

A web app signs a user in with the **authorization code** grant. The browser goes to the authorization server's
`/authorize` endpoint, which sends it back to the app's `redirect_uri` with a one-time `code`; the app then exchanges
the code for tokens at the token endpoint. A public client, one that cannot keep a secret, such as `warehouse-web`,
adds **PKCE**: it sends a hash of a random `code_verifier` as `code_challenge` with the first step, and the verifier
itself with the second.

```mermaid
sequenceDiagram
    accTitle: The authorization code flow with PKCE against mock-server
    participant B as Browser
    participant A as warehouse-web
    participant M as mock-server
    A->>B: redirect to /authorize, with code_challenge and state
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 to /callback?code=wc-code-1&state=...
    B->>A: GET /callback?code=wc-code-1&state=...
    A->>M: POST /oauth/token, code and code_verifier
    M-->>A: 200, access, refresh and ID tokens
```

The examples in this section and the next start from an empty server:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

The authorization endpoint answers with a redirect, which carries the `state` the app sent so that the app accepts
it. A Velocity response template copies `state` from the request into the `Location` header; `$!` writes nothing
when the request has no `state`:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/authorize",
    "queryStringParameters": {
      "response_type": ["code"],
      "client_id": ["warehouse-web"],
      "redirect_uri": ["https://warehouse.example.com/callback"],
      "code_challenge_method": ["S256"],
      "code_challenge": ["[A-Za-z0-9_-]{43}"]
    }
  },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 302, \"headers\": {\"Location\": [\"https://warehouse.example.com/callback?code=wc-code-1&state=$!request.queryStringParameters.state[0]\"]}}"
  }
}'
```

The challenge differs on every run, so the matcher accepts any 43-character Base64url value, the length of an S256
challenge. The browser's request is redirected with the code and its own `state`:

```bash
curl -i 'http://localhost:1080/authorize?response_type=code&client_id=warehouse-web&redirect_uri=https%3A%2F%2Fwarehouse.example.com%2Fcallback&code_challenge_method=S256&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=af0ifjsldkj'
```

```text
HTTP/1.1 302 Found
Location: https://warehouse.example.com/callback?code=wc-code-1&state=af0ifjsldkj
connection: keep-alive
content-length: 0
```

The token endpoint exchanges that code. The verifier also changes on every run, so it is matched by its allowed
characters and length, 43 to 128:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["authorization_code"],
        "code": ["wc-code-1"],
        "redirect_uri": ["https://warehouse.example.com/callback"],
        "client_id": ["warehouse-web"],
        "code_verifier": ["[A-Za-z0-9._~-]{43,128}"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["no-store"] },
    "body": {
      "access_token": "wc-access-1",
      "token_type": "Bearer",
      "expires_in": 300,
      "refresh_token": "wc-refresh-1",
      "id_token": "wc-id-token-1",
      "scope": "openid profile inventory:read"
    }
  }
}'
```

```bash
curl -i -X POST http://localhost:1080/oauth/token \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode 'code=wc-code-1' \
  --data-urlencode 'redirect_uri=https://warehouse.example.com/callback' \
  --data-urlencode 'client_id=warehouse-web' \
  --data-urlencode 'code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
```

A confidential client, a server-side app with a secret, sends `client_secret` as one more form field or as Basic
credentials, as in [Get a token for a service](#get-a-token-for-a-service); add it to the matcher.

These expectations do not check that the verifier hashes to the challenge, and `wc-id-token-1` is a placeholder, not
a JWT. When the app validates either, use the [built-in OpenID Connect provider](oidc-provider.md): it checks the
PKCE pair and signs real ID tokens.

## Refresh an expired token

Access tokens expire, and the app trades its **refresh token** for a new one. To test that path, make the API refuse
the first token once, answer the refresh, and accept the new token. Many servers also **rotate** refresh tokens:
the answer carries a new refresh token, and the old one stops working. `times` stages that: the refresh succeeds
once, and the expectation after it answers every later use of `wc-refresh-1` with `invalid_grant`.

```bash status=201,201,201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wc-access-1"] }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": {
      "WWW-Authenticate": ["Bearer error=\"invalid_token\", error_description=\"The access token expired\""]
    }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["refresh_token"],
        "refresh_token": ["wc-refresh-1"],
        "client_id": ["warehouse-web"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "access_token": "wc-access-2",
      "token_type": "Bearer",
      "expires_in": 300,
      "refresh_token": "wc-refresh-2"
    }
  },
  "times": { "remainingTimes": 1 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["refresh_token"],
        "refresh_token": ["wc-refresh-1"]
      }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "invalid_grant", "error_description": "The refresh token is no longer valid" }
  }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Authorization": ["Bearer wc-access-2"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": { "sku": "42", "inStock": 3 }
  }
}'
```

The app's calls, in order: the expired token is refused, the refresh succeeds, the new token reads the stock level,
and a second refresh with the old refresh token fails:

```bash status=401,200,200,400
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-1'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-2'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
```

The last answer is what an app sees when a user's session has ended for good; the usual reaction is to send the user
to sign in again.

## Check what the code sent

The server records every request, so a test can check what the app sent to the authorization server as well as to
the API. This verification checks that the app exchanged its code exactly once, and sent a PKCE verifier with it:

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("POST")
        .withPath("/oauth/token")
        .withBody(params(
            param("grant_type", "authorization_code"),
            param("code_verifier", "[A-Za-z0-9._~-]{43,128}")
        )),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// at least once and at most once
await mockServer.verify(
  {
    method: 'POST',
    path: '/oauth/token',
    body: {
      type: 'PARAMETERS',
      parameters: {
        grant_type: ['authorization_code'],
        code_verifier: ['[A-Za-z0-9._~-]{43,128}'],
      },
    },
  },
  1,
  1,
);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(
        method="POST",
        path="/oauth/token",
        body={
            "type": "PARAMETERS",
            "parameters": {
                "grant_type": ["authorization_code"],
                "code_verifier": ["[A-Za-z0-9._~-]{43,128}"],
            },
        },
    ),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": {
        "grant_type": ["authorization_code"],
        "code_verifier": ["[A-Za-z0-9._~-]{43,128}"]
      }
    }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

The same verification with `"grant_type": ["refresh_token"]` and `"atMost": 1` catches an app that refreshes more
often than it should; it fails here, with `406`, because the app above refreshed twice. [Verification](verification.md)
covers counts, sequences and waiting for a request that arrives later.

## Give each request its own token

A fixed token is easiest to assert on. When tests running in parallel must not share one, or the code checks the
time a token was issued, a response template builds the token per request. `$uuid` is a new random UUID on every
request, and `$now_epoch` the current time in seconds since 1970. Replace the fixed client credentials answer:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["client_credentials"] }
    }
  },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"headers\": {\"Content-Type\": [\"application/json\"]}, \"body\": {\"access_token\": \"$uuid\", \"token_type\": \"Bearer\", \"expires_in\": 3600, \"issued_at\": $now_epoch}}"
  }
}'
```

```bash
curl -s -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

```text
{
  "access_token" : "f4fc2e8f-2a8e-4490-87e2-24c52e2c4200",
  "token_type" : "Bearer",
  "expires_in" : 3600,
  "issued_at" : 1796162310
}
```

Mustache templates have the same values as `{{uuid}}` and `{{now_epoch}}`. A `JAVASCRIPT` template is accepted
when you create the expectation, but this server has no JavaScript engine: a request it matches is answered `500`,
with the header `x-mockserver-template-error: true`. Use Velocity or Mustache.
[Response templates](response-templates.md) lists every variable and what a template can read from the request.

## Stage authorization server errors

A token endpoint refuses a request with a status and a JSON body whose `error` field names the reason. These are the
ones an app most needs to handle:

| `error` | Status | When a real server sends it |
| --- | --- | --- |
| `invalid_client` | `401` | the client's id or secret is wrong |
| `invalid_grant` | `400` | the code or refresh token is expired, used or unknown |
| `unsupported_grant_type` | `400` | the server does not offer that grant |
| `invalid_scope` | `400` | the client asked for a scope it may not have |
| `invalid_request` | `400` | a required field is missing |

Each is one expectation. Start from an empty server, then add three:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "client_id": ["warehouse-sync"], "client_secret": ["!s3cret"] }
    }
  },
  "httpResponse": {
    "statusCode": 401,
    "headers": { "WWW-Authenticate": ["Basic realm=\"warehouse\""] },
    "body": { "error": "invalid_client", "error_description": "Client authentication failed" }
  }
}
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["authorization_code"], "code": ["wc-code-used"] }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "invalid_grant", "error_description": "The code has already been used" }
  }
}
```

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
      "type": "PARAMETERS",
      "parameters": { "grant_type": ["password"] }
    }
  },
  "httpResponse": {
    "statusCode": 400,
    "body": { "error": "unsupported_grant_type", "error_description": "The password grant is not offered" }
  }
}
```

A wrong secret, a code used twice, and the password grant:

```bash status=401,400,400
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=guess'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=authorization_code&code=wc-code-used&client_id=warehouse-web'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=password&username=picker-7&password=secret'
```

A failure that happens only sometimes, such as a token endpoint that answers `503` once and then recovers, is staged
with `times` and `priority`, as in [How the server picks an answer](getting-started.md#how-the-server-picks-an-answer).

## Serve discovery, JWKS and userinfo

An OpenID Connect client usually starts by reading the provider's **discovery document**,
`/.well-known/openid-configuration`, which names every other endpoint. Serve it with every URL pointing at this
server, so the client's later calls come here too:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/.well-known/openid-configuration" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "issuer": "http://localhost:1080",
      "authorization_endpoint": "http://localhost:1080/authorize",
      "token_endpoint": "http://localhost:1080/oauth/token",
      "userinfo_endpoint": "http://localhost:1080/userinfo",
      "jwks_uri": "http://localhost:1080/.well-known/jwks.json",
      "response_types_supported": ["code"],
      "subject_types_supported": ["public"],
      "id_token_signing_alg_values_supported": ["RS256"],
      "scopes_supported": ["openid", "profile", "email", "inventory:read", "inventory:write"],
      "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "none"],
      "grant_types_supported": ["authorization_code", "client_credentials", "refresh_token"],
      "code_challenge_methods_supported": ["S256"]
    }
  }
}'
```

The `issuer` must be the address the client was configured with, the one it reads the document from; a client that
runs in a container and reaches the server by another name needs that name here.

The key set, at `jwks_uri`, lists the public keys that ID tokens are signed with. A client that only needs the
endpoint to exist accepts any well-formed key:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/.well-known/jwks.json" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "keys": [{
        "kty": "RSA",
        "use": "sig",
        "alg": "RS256",
        "kid": "warehouse-key-1",
        "e": "AQAB",
        "n": "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw"
      }]
    }
  }
}'
```

The userinfo endpoint returns the signed-in user's claims to a caller with a bearer token:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/userinfo",
    "headers": { "Authorization": ["Bearer .+"] }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "sub": "picker-7",
      "name": "Pat Picker",
      "email": "pat@example.com",
      "email_verified": true
    }
  }
}'
```

```bash
curl -s http://localhost:1080/.well-known/openid-configuration
curl -s http://localhost:1080/userinfo -H 'Authorization: Bearer wc-access-1'
```

> [!TIP]
> A client that verifies ID token signatures needs a key set whose private key signed the tokens. Rather than generate
> a key pair and sign tokens yourself, use the built-in provider below.

### Stand up the whole provider in one call

`PUT /mockserver/oidc` creates a complete OpenID Connect provider on this server: discovery, key set, token,
authorization, userinfo, introspection, revocation, logout and device authorization endpoints, with tokens signed by
a key the provider generates and publishes. Its endpoints are expectations too, added after the ones the server
already has, and the first match answers; clear the hand-built ones first, or they answer in its place:

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/.well-known/.*" }'
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/userinfo" }'
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{}'
```

Its token endpoint is `/token`, and its tokens verify against its key set:

```bash
curl -s -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory:read'
curl -s http://localhost:1080/.well-known/jwks.json
```

[Mock an OIDC / OAuth2 provider](oidc-provider.md) has its endpoints, its claims, its signing keys and algorithms, and
the switches that make it refuse requests.

## How the matching works

The fields this page uses, all part of an expectation's `httpRequest`:

| To match | Write | Matches |
| --- | --- | --- |
| form fields of a token request | `"body": { "type": "PARAMETERS", "parameters": { "grant_type": ["client_credentials"] } }` | a URL-encoded body with each listed field; other fields, their order and `Content-Type` are ignored |
| a field by pattern | `"code_verifier": ["[A-Za-z0-9._~-]{43,128}"]` | a value the regular expression matches in full |
| a field with any other value | `"client_secret": ["!s3cret"]` | the field present with a different value |
| one exact token | `"headers": { "Authorization": ["Bearer wh-token-1"] }` | that header value |
| any bearer token | `"headers": { "Authorization": ["Bearer .+"] }` | a non-empty bearer token |
| no `Authorization` header | `"headers": { "!Authorization": [".*"] }` | a request without the header |
| credentials other than a token | `"headers": { "Authorization": ["!Bearer wh-token-1"] }` | the header present with another value |
| Basic client credentials | `"headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] }` | `client_id:client_secret` in Base64 |
| a query parameter of `/authorize` | `"queryStringParameters": { "client_id": ["warehouse-web"] }` | the decoded parameter; others are ignored |
| a JWT's claims | `"jwt": { "claims": { "scope": ".*inventory:write.*" } }` | a bearer JWT whose claims match; the signature is not checked |

The `jwt` matcher's fields:

| Field | Matches | Default |
| --- | --- | --- |
| `claims` | each named claim, by exact value or regular expression; `!` negates | none |
| `issuer` | the `iss` claim | not checked |
| `audience` | the `aud` claim | not checked |
| `algorithm` | the token header's `alg` | not checked |
| `header` | the request header the token is read from | `authorization` |
| `scheme` | the prefix before the token in that header | `Bearer` |

A claim, issuer, audience or algorithm the token does not carry does not match, unless the criterion is negated
(`"!admin"`): a negated criterion matches when the value is absent.

When several expectations match a request, the one with the highest `priority` answers, and among equal priorities
the oldest. `times` limits how often an expectation answers; once used up, the next matching expectation answers.

## Where to go next

| To | Read |
| --- | --- |
| stand up a provider with signed, verifiable tokens | [Mock an OIDC / OAuth2 provider](oidc-provider.md) |
| match on anything else in a request | [Creating expectations](creating-expectations.md) |
| build answers from the request | [Response templates](response-templates.md) |
| serve the token endpoint over HTTPS | [HTTPS and TLS](tls.md) |
| let a browser app call the token endpoint from another origin | [CORS](cors.md) |
| require a JWT on the server's own REST API | [Control plane authentication](control-plane-auth.md) |
