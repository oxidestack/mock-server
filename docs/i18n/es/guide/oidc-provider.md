# Simular un proveedor de OpenID Connect

<!-- languages:begin -->
[English](../../../guide/oidc-provider.md) · [Русский](../../ru/guide/oidc-provider.md) · [中文](../../zh/guide/oidc-provider.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/oidc-provider.md: df189eb662d2 -->

El código que inicia sesión de usuarios o comprueba tokens bearer necesita un proveedor de identidad con el que hablar.
Una petición, `PUT /mockserver/oidc`, convierte mock-server en uno: publica un documento de descubrimiento y una clave de
firma, y responde a los endpoints de autorización, token, userinfo, introspección, revocación, cierre de sesión y
dispositivo. Los tokens que emite están firmados con la clave que publica, así que una biblioteca que los verifica contra
el documento de descubrimiento los acepta como aceptaría los de un proveedor real.

Úselo para probar una aplicación que inicia sesión de usuarios con OpenID Connect, una API que valida tokens de acceso o
una herramienta de línea de comandos que usa el flujo de dispositivo; y para probar cómo tratan un token caducado, de un
emisor equivocado o con la firma rota. Para escribir usted mismo las respuestas del proveedor, una expectativa cada vez,
vea [OAuth2](oauth2.md).

```mermaid
sequenceDiagram
    accTitle: Una aplicación inicia sesión de un usuario contra el proveedor simulado
    accDescr: La aplicación lee el descubrimiento, envía el navegador a authorize y luego cambia el código por tokens.
    participant B as Navegador
    participant A as Su aplicación
    participant M as mock-server
    A->>M: GET /.well-known/openid-configuration
    M-->>A: los endpoints y el emisor
    A->>B: 302 a /authorize
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 al redirect_uri con code y state
    B->>A: GET /callback?code=...&state=...
    A->>M: POST /token (code, code_verifier)
    M-->>A: id_token, access_token, refresh_token
    A->>M: GET /.well-known/jwks.json
    M-->>A: la clave pública que los verifica
```

Los ejemplos de esta página simulan el proveedor de una tienda en línea: su aplicación web, `shop-web`, inicia sesión de
la clienta Ada y llama a la API de pedidos de la tienda, `orders-api`, con su token de acceso.

## Crear el proveedor

Envíe la configuración del proveedor. Todos los campos son opcionales: un cuerpo vacío (`{}`) da un proveedor con los
valores por defecto de la tabla [Configuración](#configuración). Este nombra al cliente, la API a la que van dirigidos los
tokens de acceso, el usuario y los claims que llevan sus tokens:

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
// mockserver-client no tiene una llamada para el proveedor: envíe la configuración por HTTP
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

# el cliente de Python no tiene una llamada para el proveedor: envíe la configuración por HTTP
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

El servidor responde `201 Created` con las nueve expectativas que añadió; el cliente Java las devuelve como
`Expectation[]`. Cada una tiene un `id` fijo, con el que puede encontrarla en el [panel](dashboard.md) o borrarla
([Borrado y reinicio](clearing-and-resetting.md)):

| `id` de la expectativa | Petición | Qué responde |
| --- | --- | --- |
| `oidc.discovery` | `GET /.well-known/openid-configuration` | el documento de descubrimiento |
| `oidc.jwks` | `GET /.well-known/jwks.json` | la clave pública de firma, como conjunto JWK |
| `oidc.authorize` | `GET /authorize` | una redirección con un código de autorización |
| `oidc.token` | `POST /token` | tokens, para cada grant de abajo |
| `oidc.userinfo` | `GET /userinfo` | los claims del usuario, para un token de acceso válido |
| `oidc.introspect` | `POST /introspect` | si un token está activo, y sus claims |
| `oidc.revoke` | `POST /revoke` | `200`, y el token deja de estar activo |
| `oidc.logout` | `GET /logout` | el fin de la sesión |
| `oidc.deviceAuthorization` | `POST /device_authorization` | un código de dispositivo y un código de usuario |

Las rutas de todos salvo el descubrimiento y el cierre de sesión se pueden cambiar ([Configuración](#configuración)); el
documento de descubrimiento siempre nombra las que están en uso.

## Apunte su aplicación al proveedor

Dé a su aplicación el **emisor** (issuer) del proveedor, `http://localhost:1080`. Una biblioteca que admite descubrimiento
lee todo lo demás del documento de descubrimiento:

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

El emisor es la dirección a la que llegó la petición: un proveedor en un puerto que eligió Docker o Testcontainers
anuncia ese puerto, que es el que usó su aplicación. Bibliotecas como Spring Security rechazan un documento de
descubrimiento cuyo emisor no es la dirección desde la que lo obtuvieron, así que deje `issuer` sin definir salvo que su
aplicación espere uno fijo ([El emisor](#el-emisor)).

Un servidor de recursos de Spring Boot solo necesita el emisor; obtiene la clave de `jwks_uri` y verifica con ella cada
token de acceso:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: http://localhost:1080
          audiences: orders-api
```

## Obtener un token para un servicio

Un servicio que llama a la API de pedidos por cuenta propia usa el grant de credenciales de cliente. Pida un scope y el
token de acceso lo lleva:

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

No hay `id_token`, porque el scope no incluye `openid`. El token de acceso es un JWT; decodifique su carga para ver los
claims que comprueba una API:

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

Una petición sin `scope` obtiene los `scopes` del proveedor, aquí los cuatro. Una petición con cualquier otro
`grant_type`, o sin él, se responde igual: el endpoint de token solo comprueba los grants de código de autorización y de
código de dispositivo.

## Iniciar sesión de un usuario

Una aplicación web inicia sesión de un usuario con el grant de código de autorización, como muestra el diagrama de la
parte superior de la página. La visita del navegador a `/authorize` no necesita página de inicio de sesión: el servidor
responde de inmediato con una redirección al `redirect_uri`, con un código nuevo y el `state` recibido. Ese código es el
que se intercambia en `/token`.

Este bloque hace de navegador y de aplicación. Usa PKCE con el método `S256`; el verifier y su challenge son el par de
ejemplo de la RFC 7636:

```bash
VERIFIER=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
CHALLENGE=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM

# el navegador: GET /authorize, y leer el código de la redirección
LOCATION=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:1080/authorize?response_type=code\
&client_id=shop-web&redirect_uri=http://localhost:3000/callback&scope=openid%20email\
&state=st-81&nonce=nc-27&code_challenge=$CHALLENGE&code_challenge_method=S256")
echo "$LOCATION"
CODE=$(echo "$LOCATION" | sed 's/.*code=\([^&]*\).*/\1/')

# la aplicación: intercambia el código y decodifica el id_token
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

El `id_token` es para el cliente, `shop-web`, y lleva el `nonce` que envió la petición de autorización; `at_hash` lo
vincula con el token de acceso emitido con él. La respuesta tiene además un `access_token` para `orders-api` y un
`refresh_token`.

El endpoint de token somete el intercambio a las reglas que aplica un proveedor real, de modo que un error en el flujo de
su aplicación también falla aquí. Cada uno responde `400` con `invalid_grant`:

- un código desconocido, ya intercambiado o de más de 60 segundos;
- un `redirect_uri` distinto del que envió la petición de autorización;
- un `code_verifier` ausente cuando la petición de autorización envió un `code_challenge`, o uno que no coincide con él
  (`plain` compara ambos tal cual; `S256`, el método cuando no se nombra ninguno, compara el challenge con el hash
  SHA-256 del verifier).

`/authorize` responde `400` cuando falta `redirect_uri`, y redirige con `error=unsupported_response_type` cuando
`response_type` no es `code`.

### Renovar los tokens

Los grants de código de autorización y de dispositivo devuelven un `refresh_token`. Cámbielo por tokens nuevos con el
grant `refresh_token`; la respuesta lleva un nuevo refresh token. El servidor no busca el refresh token, así que se
acepta cualquier valor:

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=refresh_token&refresh_token=mock-refresh-0d7479be'
```

## Iniciar sesión de un dispositivo

Un televisor o una herramienta de línea de comandos sin navegador usa el grant de autorización de dispositivo (RFC
8628). Pide un código de dispositivo, muestra al usuario el `user_code` y el `verification_uri`, y consulta el endpoint de
token hasta que el usuario lo ha aprobado. No hay página de aprobación: el `deviceCodePendingPolls` del proveedor indica
a cuántas consultas se responde `authorization_pending` antes de aprobar el dispositivo. Cree un proveedor que hace
esperar al dispositivo dos consultas:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-tv",
  "subject": "ada",
  "deviceCodePendingPolls": 2
}'
```

Luego inicie el flujo y consulte tres veces:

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

La respuesta de autorización de dispositivo es así; el código de usuario son ocho letras de un alfabeto sin vocales, en
dos grupos de cuatro:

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

El servidor no sirve nada en `/device`: el URI está ahí para que su herramienta lo muestre. Con el
`deviceCodePendingPolls` por defecto de `0`, la primera consulta recibe los tokens. Un código de dispositivo da tokens
una sola vez; después, y 300 segundos tras emitirse, el endpoint de token responde `400` con `expired_token`. El
servidor no obliga al dispositivo a respetar `interval`: responde a cada consulta de inmediato.

## Comprobar, revocar y cerrar sesión

El proveedor también responde a las llamadas que un servidor de recursos o una aplicación hacen sobre un token que
tienen. Cree de nuevo el proveedor de la tienda, lo que sustituye al del ejemplo del dispositivo:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": { "name": "Ada Lovelace", "email": "ada@example.com", "email_verified": true }
}'
```

Luego lleve un token por userinfo, introspección y revocación:

```bash status=200,200,200,200,200,401
TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)

# userinfo: los claims del usuario, para un token bearer válido
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"

# introspección (RFC 7662): activo, con los claims del token
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, aud}'

# revocación (RFC 7009), y luego ambas de nuevo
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

- **`/userinfo`** responde con el `sub` del token y todos los claims adicionales. Sin una cabecera
  `Authorization: Bearer` responde `401` con `WWW-Authenticate: Bearer`; con un token que no está activo, `401` con
  `WWW-Authenticate: Bearer error="invalid_token", ...` y `{"error":"invalid_token"}`.
- **`/introspect`** comprueba el token recibido: un token opaco se busca, un JWT se verifica contra la clave del
  proveedor y sus `exp`, `nbf` e `iat` (con 60 segundos de margen). Un token activo responde `active: true` y sus
  claims; cualquier otro (desconocido, caducado, revocado, manipulado, firmado con otra clave) responde solo
  `{"active": false}`. Una petición sin `token` responde `400` con `invalid_request`.
- **`/revoke`** responde `200` con cuerpo vacío, sea cual sea el token, y desde entonces el token no está activo.

`/logout` termina una sesión. Con un `post_logout_redirect_uri` redirige allí, añadiendo el `state` recibido; sin él
responde `200` con una breve página HTML:

```bash
curl -s -i 'http://localhost:1080/logout?post_logout_redirect_uri=http://localhost:3000/&state=st-90' | head -2
```

```text
HTTP/1.1 302 Found
location: http://localhost:3000/?state=st-90
```

## Exigir autenticación del cliente

Por defecto el endpoint de token responde a cualquiera. Defina `enforceClientAuthentication` para que compruebe las
credenciales del cliente, `clientId` y `clientSecret`, enviadas de cualquiera de las dos formas que permite OAuth 2.0: una
cabecera `Authorization: Basic` (`client_secret_basic`) o los parámetros de formulario `client_id` y `client_secret`
(`client_secret_post`):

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

La primera petición de abajo se autentica con una cabecera Basic, la segunda con parámetros de formulario; la tercera no
envía credenciales:

```bash status=200,200,401
curl -s -o /dev/null -u shop-web:shop-web-secret -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
curl -s -o /dev/null -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=shop-web&client_secret=shop-web-secret'
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
```

```text
{"error":"invalid_client","error_description":"client authentication failed"}
```

Unas credenciales ausentes o erróneas reciben `401` con ese cuerpo y una cabecera `WWW-Authenticate: Basic`. Sin
`clientSecret` en la configuración, el secreto es `mock-client-secret`.

## Emitir tokens de acceso opacos

Algunos proveedores emiten tokens de acceso que son referencias, no JWT, y las API solo saben de ellos por introspección.
Defina `opaqueAccessToken` para emitir esos tokens; el `id_token` sigue siendo un JWT firmado:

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

Un token opaco está activo hasta que caduca, se revoca o se reinicia el servidor. Un proveedor así solo introspecciona
sus tokens opacos: un JWT no está activo en él.

## Probar las rutas de fallo

Tres ajustes hacen que el proveedor emita tokens que su código debe rechazar, para que pueda probar que lo hace. Cada
uno se aplica a todos los tokens que emite el proveedor:

| Ajuste | Qué tienen mal los tokens |
| --- | --- |
| `issueExpiredToken` | `exp` está una hora en el pasado |
| `wrongIssuer` | `iss` es el emisor con `/wrong` añadido, así que no coincide con el documento de descubrimiento |
| `tamperedSignature` | se cambia el primer carácter de la firma, así que no se verifica contra el JWKS (un token de acceso opaco se deja tal cual) |

La API bajo prueba debería responder `401` a cada uno de estos tokens. El propio proveedor no acepta uno caducado:

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"issueExpiredToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
```

```text
{"active":false}
```

Para que los tokens de una prueba fallen y los de la siguiente pasen, cree el proveedor de nuevo con el ajuste cambiado;
la sección siguiente dice qué sustituye eso.

## Cómo funciona el proveedor

### Un proveedor cada vez

Cada `PUT /mockserver/oidc` añade sus nueve expectativas con los mismos ids fijos, así que una segunda llamada sustituye
las expectativas del primer proveedor, y el documento de descubrimiento describe el más reciente. Los códigos, códigos de
dispositivo, tokens opacos y revocaciones permanecen en el servidor hasta un [reinicio](clearing-and-resetting.md), que
también elimina el proveedor y sus expectativas; después, `/.well-known/openid-configuration` responde `404`. El servidor
guarda como máximo 10 000 códigos, códigos de dispositivo, tokens opacos y revocaciones de cada tipo, descartando
primero los más antiguos.

### La clave de firma

Sin material de clave, el servidor genera un par de claves para el `signingAlgorithm` en cada llamada, con un id de clave
(`kid`) aleatorio. Un cliente que guardó en caché el JWKS de un proveedor anterior se encuentra entonces una clave que no
conoce. Para mantener la misma clave entre llamadas y reinicios del servidor, suminístrela, con un `keyId` fijo:

- `jwkJson`: un JWK privado, RSA o EC, como cadena JSON. Su `kid` se usa cuando no se define `keyId`.
- `privateKeyPem`: una clave privada PEM; con `certificatePem`, la clave publicada es la del certificado. Una clave EC, o
  una RSA sin sus parámetros CRT, necesita el certificado.

La clave debe ser adecuada para el algoritmo: una clave RSA para `RS256`, `RS384` y `RS512`, una clave EC en la curva
correspondiente para `ES256` (P-256), `ES384` (P-384) y `ES512` (P-521). Una clave de otro tipo, un JWK solo con parte
pública u otro algoritmo (`HS256`) se rechaza con `400` y un mensaje que dice por qué.

### El emisor

Cuando no se define `issuer`, cada endpoint que lo nombra (el documento de descubrimiento, el `iss` de cada token, el URI
de verificación de un código de dispositivo) lo construye a partir de la petición: `https` tras un proxy que envía
`X-Forwarded-Proto: https` o cuando la petición llegó por TLS, y si no `http`; luego la cabecera `Host` de la petición.
Sin cabecera `Host` es `http://localhost:1080`. Un `issuer` definido se usa tal cual, sin `/` final.

### Qué llevan los tokens

| Claim | Token de acceso | Token de ID |
| --- | --- | --- |
| `iss` | el emisor | el emisor |
| `sub` | `subject` | `subject` |
| `aud` | `audience` | `clientId` |
| `iat`, `nbf` | la hora de emisión | la hora de emisión |
| `exp` | `iat` más `tokenExpirySeconds` | igual |
| `scope` | el scope concedido | — |
| `client_id` | `clientId` | — |
| `nonce` | — | el `nonce` de la petición de autorización, cuando lo envió |
| `at_hash` | — | la mitad izquierda del hash del token de acceso (SHA-256, -384 o -512, según el algoritmo) |
| cada entrada de `additionalClaims` | sí | sí |

Un token de ID se emite solo cuando el scope concedido incluye `openid`. El scope concedido es el que pidió la petición
(el parámetro de formulario `scope`, o el de la petición de autorización o de dispositivo), y si no, los `scopes` del
proveedor. La respuesta de token lleva `token_type` `Bearer`, `expires_in`, `scope` y, en los grants de código de
autorización, código de dispositivo y refresh token, un `refresh_token`. Las respuestas de token llevan
`cache-control: no-store`.

## Configuración

El cuerpo de `PUT /mockserver/oidc`; todos los campos son opcionales. La [referencia de la API](api.md) tiene el esquema.

| Campo | Valor por defecto | Significado |
| --- | --- | --- |
| `issuer` | de la petición | la URL del emisor ([El emisor](#el-emisor)) |
| `subject` | `mock-user` | el usuario: `sub` en los tokens y en userinfo |
| `clientId` | `mock-client` | el cliente: `aud` del token de ID, `client_id` del token de acceso |
| `clientSecret` | `mock-client-secret` | el secreto que comprueba `enforceClientAuthentication` |
| `audience` | `mock-audience` | `aud` del token de acceso |
| `scopes` | `["openid", "profile", "email"]` | el scope concedido cuando una petición no nombra ninguno; también `scopes_supported` |
| `tokenExpirySeconds` | `3600` | la vida de los tokens: `expires_in`, y `exp` tras `iat` |
| `additionalClaims` | ninguno | claims añadidos a ambos tokens y a userinfo |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` o `ES512` |
| `jwkJson` | generada | la clave de firma como JWK privado ([La clave de firma](#la-clave-de-firma)) |
| `privateKeyPem`, `certificatePem` | generada | la clave de firma en PEM y su certificado |
| `keyId` | el `kid` del JWK, si no aleatorio | el `kid` de la clave y de cada token |
| `jwksPath` | `/.well-known/jwks.json` | la ruta del endpoint JWKS |
| `authorizePath` | `/authorize` | la ruta del endpoint de autorización |
| `tokenPath` | `/token` | la ruta del endpoint de token |
| `userinfoPath` | `/userinfo` | la ruta del endpoint userinfo |
| `introspectPath` | `/introspect` | la ruta del endpoint de introspección |
| `revokePath` | `/revoke` | la ruta del endpoint de revocación |
| `deviceAuthorizationPath` | `/device_authorization` | la ruta del endpoint de autorización de dispositivo |
| `deviceCodePendingPolls` | `0` | consultas a las que se responde `authorization_pending` antes de aprobar un dispositivo |
| `enforceClientAuthentication` | `false` | comprobar las credenciales del cliente en el endpoint de token |
| `opaqueAccessToken` | `false` | emitir tokens de acceso que son referencias, comprobados por introspección |
| `issueExpiredToken` | `false` | emitir tokens cuyo `exp` ya pasó |
| `wrongIssuer` | `false` | emitir tokens cuyo `iss` no coincide con el documento de descubrimiento |
| `tamperedSignature` | `false` | emitir tokens cuya firma no se verifica |

## Errores que responden los endpoints

| Endpoint | Cuándo | Estado | Cuerpo o cabecera |
| --- | --- | --- | --- |
| `PUT /mockserver/oidc` | un `signingAlgorithm` desconocido, o una clave que no se puede leer o no es adecuada | `400` | el motivo, como texto |
| `/authorize` | no hay `redirect_uri` | `400` | `invalid_request` |
| `/authorize` | `response_type` distinto de `code` | `302` | `error=unsupported_response_type` en la redirección |
| `/token` | autenticación del cliente exigida y fallida | `401` | `invalid_client`, `WWW-Authenticate: Basic` |
| `/token` | un código, `redirect_uri` o verifier PKCE incorrecto | `400` | `invalid_grant` |
| `/token` | un dispositivo aún no aprobado | `400` | `authorization_pending` |
| `/token` | un código de dispositivo desconocido, usado o caducado | `400` | `expired_token` |
| `/userinfo` | no hay token bearer | `401` | `WWW-Authenticate: Bearer` |
| `/userinfo` | un token que no está activo | `401` | `invalid_token` |
| `/introspect` | no hay parámetro `token` | `400` | `invalid_request` |

## Adónde ir después

| Para | Lea |
| --- | --- |
| escribir usted mismo las respuestas del proveedor, o simular un solo endpoint de un proveedor | [OAuth2](oauth2.md) |
| simular en su lugar un proveedor de identidad SAML | [SAML](../../../guide/saml.md) |
| iniciar un servidor para cada ejecución de pruebas, en un puerto que elige Docker | [Testcontainers](../../../guide/testcontainers.md) |
| crear el proveedor desde el panel | [Panel](dashboard.md) |
