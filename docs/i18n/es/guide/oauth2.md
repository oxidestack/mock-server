# Simular flujos de OAuth2

<!-- languages:begin -->
[English](../../../guide/oauth2.md) · [Русский](../../ru/guide/oauth2.md) · [中文](../../zh/guide/oauth2.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/oauth2.md: e1bb3f115744 -->

El código que llama a una API protegida con OAuth2 primero pide un token de acceso a un servidor de autorización y
luego envía ese token en cada llamada. Esta página simula ambos lados con expectativas (expectations) corrientes, de
modo que tus pruebas deciden qué token se emite, qué llamadas abre y cuándo caduca o se rechaza.

Con las expectativas defines a mano cada token, cada claim y cada error, que es lo que necesita una prueba de los
caminos desafortunados. Cuando el código bajo prueba obtiene un documento de discovery y comprueba las firmas de los
tokens con un conjunto de claves, el [proveedor OpenID Connect integrado](../../../guide/oidc-provider.md) es el camino más corto: una
sola llamada levanta el proveedor completo, con tokens firmados por una clave que él mismo publica.

```mermaid
sequenceDiagram
    accTitle: Un servicio obtiene un token y después llama a la API con él
    accDescr: Tanto el servidor de autorización como la API de inventario son expectativas del mismo mock-server.
    participant C as Código bajo prueba
    participant M as mock-server
    C->>M: POST /oauth/token (client credentials)
    M-->>C: 200, access_token wh-token-1
    C->>M: GET /inventory/42, Authorization: Bearer wh-token-1
    M-->>C: 200, el nivel de existencias
```

Los ejemplos giran en torno a un almacén. Un servicio en segundo plano, `warehouse-sync`, lee los niveles de existencias
de la API de inventario, `GET /inventory/42`, con un token que obtiene para sí mismo. Una aplicación web,
`warehouse-web`, inicia la sesión del personal y actúa en su nombre. El servidor de autorización y la API viven ambos en
el servidor de [Primeros pasos](../../../guide/getting-started.md), en `localhost:1080`; apunta allí la URL de tokens y la URL base de
la API del código.

## Obtener un token para un servicio

Un servicio sin usuario detrás usa la concesión **client credentials**: envía su propio `client_id` y `client_secret` al
endpoint de tokens como formulario y recibe un token de acceso. Compara el formulario con un comparador de cuerpo
`PARAMETERS` y responde con el token:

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

La petición de token que envía el servicio ahora recibe el token:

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

Un cuerpo de respuesta dado como objeto JSON se envía como JSON, con `Content-Type: application/json; charset=utf-8`
añadido. El comparador de formulario lee el cuerpo como campos de formulario codificados en URL, los decodifica y exige
que cada campo indicado esté presente con un valor coincidente; su orden y cualquier otro campo no importan, ni tampoco
el `Content-Type` de la petición. Una petición sin `client_secret`, o con otro secreto, no coincide, y el servidor la
responde con `404`.

### Cuando el cliente envía sus credenciales en una cabecera

Muchas bibliotecas OAuth2 envían las credenciales del cliente como autenticación HTTP Basic, `Authorization: Basic`
seguido de `client_id:client_secret` en Base64, y envían solo el tipo de concesión. Compara esa cabecera en lugar de los
campos del formulario:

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

`d2FyZWhvdXNlLXN5bmM6czNjcmV0` es `warehouse-sync:s3cret` en Base64 (`printf 'warehouse-sync:s3cret' | base64`), así que
`curl -u` envía exactamente esa cabecera:

```bash
curl -i -u warehouse-sync:s3cret -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

### Responder a una solicitud de un alcance más estrecho

Un cliente que pide menos que todo envía un campo `scope`. Su petición también coincide con la primera expectativa,
cuyo comparador no menciona `scope`, así que dale a la respuesta más estrecha una `priority` mayor: el servidor toma la
expectativa coincidente con la prioridad más alta.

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

La respuesta es `wh-read-token`. Un alcance de varios valores es un solo campo, con los valores separados por espacios
(`"scope": ["inventory:read inventory:write"]`); un formulario envía el espacio como `+` o `%20`, y ambos coinciden.

## Proteger la API con el token

Las expectativas de la API deciden qué tokens la abren. Tres de ellas cubren lo que necesitan la mayoría de las
pruebas: el token correcto recibe el nivel de existencias, una petición sin cabecera `Authorization` recibe `401`, y una
petición con cualquier otra credencial recibe `401` con `error="invalid_token"`.

```mermaid
flowchart TD
    accTitle: Cómo responden las expectativas de la API de inventario a un GET
    R[GET /inventory/42] --> H{¿Cabecera Authorization?}
    H -->|ninguna| U[401, sin token]
    H -->|Bearer wh-token-1| OK[200, el nivel de existencias]
    H -->|cualquier otra| I[401, invalid_token]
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

Con el token, sin cabecera y con otro token:

```bash status=200,401,401
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wh-token-1'
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer stolen-token'
```

Un `!` niega lo que le sigue. En el nombre de una cabecera, `"!Authorization": [".*"]` coincide con una petición que no
tiene cabecera `Authorization`. En un valor, `["!Bearer wh-token-1"]` coincide con una petición cuya cabecera
`Authorization` contiene cualquier otra cosa. Para abrir la API a cualquier token bearer en lugar de a uno, compara el
valor con una expresión regular, `["Bearer .+"]`.

> [!WARNING]
> `"!Authorization": ["Bearer .+"]` no significa «ningún token bearer». Niega solo el nombre, así que coincide con una
> petición que tiene *otra* cabecera cuyo valor coincide con `Bearer .+`; una petición sin cabecera `Authorization`, o
> con credenciales `Basic`, no coincide con ella. Usa las dos formas de arriba.

### Responder según lo que permite el token

Un token que es un JWT lleva sus alcances y su sujeto como claims. El comparador `jwt` lee el token de la cabecera
`Authorization`, tras el prefijo `Bearer `, y compara sus claims, cada uno con un valor exacto o una expresión regular.
Aquí un token cuyo claim `scope` incluye `inventory:write` puede actualizar el artículo 42, y cualquier otro token
bearer recibe `403` con `error="insufficient_scope"`:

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

Lo muestran dos tokens de prueba sin firmar: el primero lleva `"scope": "inventory:read inventory:write"`, el segundo
`"scope": "inventory:read"`.

```bash status=204,403
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtYW5hZ2VyLTIiLCJzY29wZSI6ImludmVudG9yeTpyZWFkIGludmVudG9yeTp3cml0ZSJ9.c2ln'
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwaWNrZXItNyIsInNjb3BlIjoiaW52ZW50b3J5OnJlYWQifQ.c2ln'
```

El comparador no comprueba la firma del token: enruta peticiones en una prueba, no las autentica. Una petición sin
token, o con uno que no es un JWT, no coincide con él. Además de `claims`, compara `issuer` (el claim `iss`),
`audience` (`aud`) y `algorithm` (el `alg` de la cabecera), y lee otra cabecera o esquema con `header` y `scheme`;
[Crear expectativas](creating-expectations.md) tiene el comparador completo.

## Iniciar sesión de un usuario con el flujo de código de autorización

Una aplicación web inicia la sesión de un usuario con la concesión **authorization code**. El navegador va al endpoint
`/authorize` del servidor de autorización, que lo devuelve al `redirect_uri` de la aplicación con un `code` de un solo
uso; la aplicación cambia entonces el código por tokens en el endpoint de tokens. Un cliente público, que no puede
guardar un secreto, como `warehouse-web`, añade **PKCE**: envía un hash de un `code_verifier` aleatorio como
`code_challenge` en el primer paso, y el propio verificador en el segundo.

```mermaid
sequenceDiagram
    accTitle: El flujo de código de autorización con PKCE contra mock-server
    participant B as Navegador
    participant A as warehouse-web
    participant M as mock-server
    A->>B: redirección a /authorize, con code_challenge y state
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 a /callback?code=wc-code-1&state=...
    B->>A: GET /callback?code=wc-code-1&state=...
    A->>M: POST /oauth/token, code y code_verifier
    M-->>A: 200, tokens de acceso, de refresco y de ID
```

Los ejemplos de esta sección y de la siguiente parten de un servidor vacío:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

El endpoint de autorización responde con una redirección, que lleva el `state` que envió la aplicación para que esta la
acepte. Una plantilla de respuesta Velocity copia `state` de la petición a la cabecera `Location`; `$!` no escribe nada
cuando la petición no tiene `state`:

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

El desafío es distinto en cada ejecución, así que el comparador acepta cualquier valor Base64url de 43 caracteres, la
longitud de un desafío S256. La petición del navegador se redirige con el código y su propio `state`:

```bash
curl -i 'http://localhost:1080/authorize?response_type=code&client_id=warehouse-web&redirect_uri=https%3A%2F%2Fwarehouse.example.com%2Fcallback&code_challenge_method=S256&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=af0ifjsldkj'
```

```text
HTTP/1.1 302 Found
Location: https://warehouse.example.com/callback?code=wc-code-1&state=af0ifjsldkj
connection: keep-alive
content-length: 0
```

El endpoint de tokens canjea ese código. El verificador también cambia en cada ejecución, así que se compara por sus
caracteres permitidos y su longitud, de 43 a 128:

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

Un cliente confidencial, una aplicación del lado del servidor con un secreto, envía `client_secret` como un campo más del
formulario o como credenciales Basic, como en [Obtener un token para un servicio](#obtener-un-token-para-un-servicio);
añádelo al comparador.

Estas expectativas no comprueban que el verificador produzca el desafío al aplicarle el hash, y `wc-id-token-1` es un
marcador de posición, no un JWT. Cuando la aplicación valide cualquiera de los dos, usa el
[proveedor OpenID Connect integrado](../../../guide/oidc-provider.md): comprueba la pareja PKCE y firma tokens de ID reales.

## Renovar un token caducado

Los tokens de acceso caducan, y la aplicación cambia su **token de refresco** por uno nuevo. Para probar ese camino, haz
que la API rechace una vez el primer token, responde a la renovación y acepta el token nuevo. Muchos servidores también
**rotan** los tokens de refresco: la respuesta lleva un nuevo token de refresco y el antiguo deja de funcionar. `times`
lo prepara: la renovación tiene éxito una vez, y la expectativa que viene después responde a todo uso posterior de
`wc-refresh-1` con `invalid_grant`.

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

Las llamadas de la aplicación, en orden: se rechaza el token caducado, la renovación tiene éxito, el token nuevo lee el
nivel de existencias y una segunda renovación con el token de refresco antiguo falla:

```bash status=401,200,200,400
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-1'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-2'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
```

La última respuesta es lo que ve una aplicación cuando la sesión de un usuario ha terminado para siempre; la reacción
habitual es enviar al usuario a iniciar sesión de nuevo.

## Comprobar lo que envió el código

El servidor registra cada petición, de modo que una prueba puede comprobar lo que la aplicación envió al servidor de
autorización además de a la API. Esta verificación comprueba que la aplicación canjeó su código exactamente una vez y
envió con él un verificador PKCE:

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
// al menos una vez y como máximo una vez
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

La misma verificación con `"grant_type": ["refresh_token"]` y `"atMost": 1` atrapa a una aplicación que renueva más a
menudo de lo debido; aquí falla, con `406`, porque la aplicación de arriba renovó dos veces.
[Verificación](../../../guide/verification.md) trata los recuentos, las secuencias y la espera de una petición que llega más tarde.

## Dar a cada petición su propio token

Un token fijo es lo más fácil de comprobar. Cuando las pruebas que se ejecutan en paralelo no deben compartir uno, o el
código comprueba la hora en que se emitió un token, una plantilla de respuesta construye el token por petición. `$uuid`
es un UUID aleatorio nuevo en cada petición, y `$now_epoch` la hora actual en segundos desde 1970. Sustituye la
respuesta fija de client credentials:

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

Las plantillas Mustache tienen los mismos valores como `{{uuid}}` y `{{now_epoch}}`. Una plantilla `JAVASCRIPT` se acepta
al crear la expectativa, pero este servidor no tiene motor de JavaScript: una petición con la que coincide se responde
con `500`, con la cabecera `x-mockserver-template-error: true`. Usa Velocity o Mustache.
[Plantillas de respuesta](../../../guide/response-templates.md) enumera cada variable y lo que una plantilla puede leer de la petición.

## Preparar errores del servidor de autorización

Un endpoint de tokens rechaza una petición con un estado y un cuerpo JSON cuyo campo `error` nombra el motivo. Estos son
los que una aplicación más necesita gestionar:

| `error` | Estado | Cuándo lo envía un servidor real |
| --- | --- | --- |
| `invalid_client` | `401` | el id o el secreto del cliente son incorrectos |
| `invalid_grant` | `400` | el código o el token de refresco han caducado, se han usado o son desconocidos |
| `unsupported_grant_type` | `400` | el servidor no ofrece esa concesión |
| `invalid_scope` | `400` | el cliente pidió un alcance que no puede tener |
| `invalid_request` | `400` | falta un campo obligatorio |

Cada uno es una expectativa. Parte de un servidor vacío y añade tres:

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

Un secreto incorrecto, un código usado dos veces y la concesión password:

```bash status=401,400,400
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=guess'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=authorization_code&code=wc-code-used&client_id=warehouse-web'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=password&username=picker-7&password=secret'
```

Un fallo que ocurre solo a veces, como un endpoint de tokens que responde `503` una vez y luego se recupera, se prepara
con `times` y `priority`, como en [Cómo elige el servidor una respuesta](../../../guide/getting-started.md).

## Servir discovery, JWKS y userinfo

Un cliente OpenID Connect suele empezar leyendo el **documento de discovery** del proveedor,
`/.well-known/openid-configuration`, que nombra todos los demás endpoints. Sírvelo con cada URL apuntando a este
servidor, para que las llamadas posteriores del cliente también vengan aquí:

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

El `issuer` debe ser la dirección con la que se configuró al cliente, aquella de la que lee el documento; un cliente que
se ejecuta en un contenedor y llega al servidor por otro nombre necesita ese nombre aquí.

El conjunto de claves, en `jwks_uri`, enumera las claves públicas con que se firman los tokens de ID. Un cliente que solo
necesita que el endpoint exista acepta cualquier clave bien formada:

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

El endpoint userinfo devuelve los claims del usuario con sesión iniciada a quien llama con un token bearer:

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
> Un cliente que verifica las firmas de los tokens de ID necesita un conjunto de claves cuya clave privada firmó los
> tokens. En lugar de generar un par de claves y firmar tokens tú mismo, usa el proveedor integrado de más abajo.

### Levantar el proveedor completo con una sola llamada

`PUT /mockserver/oidc` crea un proveedor OpenID Connect completo en este servidor: endpoints de discovery, de conjunto de
claves, de tokens, de autorización, de userinfo, de introspección, de revocación, de cierre de sesión y de autorización
de dispositivo, con tokens firmados por una clave que el proveedor genera y publica. Sus endpoints también son
expectativas, añadidas después de las que el servidor ya tiene, y responde la primera que coincide; borra antes las
construidas a mano, o responderán ellas en su lugar:

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/.well-known/.*" }'
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/userinfo" }'
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{}'
```

Su endpoint de tokens es `/token`, y sus tokens se verifican con su conjunto de claves:

```bash
curl -s -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory:read'
curl -s http://localhost:1080/.well-known/jwks.json
```

[Simular un proveedor OIDC / OAuth2](../../../guide/oidc-provider.md) tiene sus endpoints, sus claims, sus claves y algoritmos de firma
y los interruptores que le hacen rechazar peticiones.

## Cómo funciona la coincidencia

Los campos que usa esta página, todos parte del `httpRequest` de una expectativa:

| Para comparar | Escribe | Coincide con |
| --- | --- | --- |
| campos de formulario de una petición de token | `"body": { "type": "PARAMETERS", "parameters": { "grant_type": ["client_credentials"] } }` | un cuerpo codificado en URL con cada campo indicado; los demás campos, su orden y el `Content-Type` se ignoran |
| un campo por patrón | `"code_verifier": ["[A-Za-z0-9._~-]{43,128}"]` | un valor con el que la expresión regular coincide por completo |
| un campo con cualquier otro valor | `"client_secret": ["!s3cret"]` | el campo presente con un valor distinto |
| un token exacto | `"headers": { "Authorization": ["Bearer wh-token-1"] }` | ese valor de cabecera |
| cualquier token bearer | `"headers": { "Authorization": ["Bearer .+"] }` | un token bearer no vacío |
| sin cabecera `Authorization` | `"headers": { "!Authorization": [".*"] }` | una petición sin la cabecera |
| credenciales que no son un token | `"headers": { "Authorization": ["!Bearer wh-token-1"] }` | la cabecera presente con otro valor |
| credenciales Basic del cliente | `"headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] }` | `client_id:client_secret` en Base64 |
| un parámetro de consulta de `/authorize` | `"queryStringParameters": { "client_id": ["warehouse-web"] }` | el parámetro decodificado; los demás se ignoran |
| los claims de un JWT | `"jwt": { "claims": { "scope": ".*inventory:write.*" } }` | un JWT bearer cuyos claims coinciden; la firma no se comprueba |

Los campos del comparador `jwt`:

| Campo | Coincide con | Por omisión |
| --- | --- | --- |
| `claims` | cada claim nombrado, por valor exacto o expresión regular; `!` niega | ninguno |
| `issuer` | el claim `iss` | no se comprueba |
| `audience` | el claim `aud` | no se comprueba |
| `algorithm` | el `alg` de la cabecera del token | no se comprueba |
| `header` | la cabecera de la petición de la que se lee el token | `authorization` |
| `scheme` | el prefijo anterior al token en esa cabecera | `Bearer` |

Un claim, un issuer, una audience o un algoritmo que el token no lleva no coincide, salvo que el criterio esté negado
(`"!admin"`): un criterio negado coincide cuando el valor está ausente.

Cuando varias expectativas coinciden con una petición, responde la de `priority` más alta y, entre prioridades iguales,
la más antigua. `times` limita cuántas veces responde una expectativa; una vez agotada, responde la siguiente
expectativa coincidente.

## Adónde ir después

| Para | Lee |
| --- | --- |
| levantar un proveedor con tokens firmados y verificables | [Simular un proveedor OIDC / OAuth2](../../../guide/oidc-provider.md) |
| comparar cualquier otra cosa de una petición | [Crear expectativas](creating-expectations.md) |
| construir respuestas a partir de la petición | [Plantillas de respuesta](../../../guide/response-templates.md) |
| servir el endpoint de tokens por HTTPS | [HTTPS y TLS](../../../guide/tls.md) |
| permitir que una aplicación de navegador llame al endpoint de tokens desde otro origen | [CORS](cors.md) |
| exigir un JWT en la propia API REST del servidor | [Autenticación del plano de control](control-plane-auth.md) |
