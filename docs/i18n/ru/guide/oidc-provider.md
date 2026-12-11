# Имитация провайдера OpenID Connect

<!-- languages:begin -->
[English](../../../guide/oidc-provider.md) · **Русский** · [中文](../../zh/guide/oidc-provider.md) · [Español](../../es/guide/oidc-provider.md)
<!-- languages:end -->
<!-- translation of docs/guide/oidc-provider.md: df189eb662d2 -->

Коду, который входит от имени пользователей или проверяет bearer-токены, нужен провайдер идентификации. Один запрос,
`PUT /mockserver/oidc`, превращает mock-server в такой провайдер: он публикует документ обнаружения и ключ подписи и
отвечает на точки авторизации, токенов, userinfo, интроспекции, отзыва, выхода и устройства. Выданные им токены
подписаны опубликованным ключом, поэтому библиотека, которая проверяет их по документу обнаружения, принимает их так же,
как приняла бы токены настоящего провайдера.

Используйте его, чтобы проверить приложение, которое входит через OpenID Connect, API, проверяющее токены доступа, или
консольную утилиту с потоком устройства; а также чтобы проверить, как они ведут себя с токеном, у которого истёк срок,
чужим издателем или испорченной подписью. Если ответы провайдера нужно писать самому, по одному ожиданию, см.
[OAuth2](oauth2.md).

```mermaid
sequenceDiagram
    accTitle: Приложение выполняет вход пользователя через имитируемого провайдера
    accDescr: Приложение читает документ обнаружения, отправляет браузер на authorize, затем меняет код на токены.
    participant B as Браузер
    participant A as Ваше приложение
    participant M as mock-server
    A->>M: GET /.well-known/openid-configuration
    M-->>A: точки и издатель
    A->>B: 302 на /authorize
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 на redirect_uri с code и state
    B->>A: GET /callback?code=...&state=...
    A->>M: POST /token (code, code_verifier)
    M-->>A: id_token, access_token, refresh_token
    A->>M: GET /.well-known/jwks.json
    M-->>A: открытый ключ для их проверки
```

Примеры на этой странице имитируют провайдера интернет-магазина: его веб-приложение `shop-web` выполняет вход клиентки
Ады и вызывает API заказов магазина, `orders-api`, с её токеном доступа.

## Создание провайдера

Отправьте конфигурацию провайдера. Все поля необязательны: пустое тело (`{}`) даёт провайдер со значениями по умолчанию из
таблицы [Конфигурация](#конфигурация). Этот пример называет клиента, API, для которого предназначены токены доступа,
пользователя и утверждения (claims), которые несут её токены:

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
// у mockserver-client нет вызова для провайдера: отправьте конфигурацию по HTTP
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

# у клиента Python нет вызова для провайдера: отправьте конфигурацию по HTTP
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

Сервер отвечает `201 Created` и девятью добавленными ожиданиями; клиент Java возвращает их как `Expectation[]`. У каждого
фиксированный `id`, по которому его можно найти в [дашборде](dashboard.md) или очистить
([Очистка и сброс](clearing-and-resetting.md)):

| `id` ожидания | Запрос | Что отвечает |
| --- | --- | --- |
| `oidc.discovery` | `GET /.well-known/openid-configuration` | документ обнаружения |
| `oidc.jwks` | `GET /.well-known/jwks.json` | открытый ключ подписи в виде набора JWK |
| `oidc.authorize` | `GET /authorize` | перенаправление с кодом авторизации |
| `oidc.token` | `POST /token` | токены, для каждого из перечисленных ниже грантов |
| `oidc.userinfo` | `GET /userinfo` | утверждения пользователя для действительного токена доступа |
| `oidc.introspect` | `POST /introspect` | активен ли токен и его утверждения |
| `oidc.revoke` | `POST /revoke` | `200`, после чего токен перестаёт быть активным |
| `oidc.logout` | `GET /logout` | завершение сессии |
| `oidc.deviceAuthorization` | `POST /device_authorization` | код устройства и код пользователя |

Пути всех точек, кроме обнаружения и выхода, можно изменить ([Конфигурация](#конфигурация)); документ обнаружения всегда
называет те, что используются.

## Настройка приложения на провайдера

Передайте приложению **издателя** (issuer) провайдера, `http://localhost:1080`. Библиотека с поддержкой обнаружения читает
всё остальное из документа обнаружения:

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

Издатель — это адрес, на который пришёл запрос: провайдер на порту, выбранном Docker или Testcontainers, объявляет именно
этот порт, тот самый, которым пользовалось ваше приложение. Библиотеки вроде Spring Security отвергают документ
обнаружения, издатель которого не совпадает с адресом, по которому его получили, поэтому не задавайте `issuer`, если
приложению не нужен фиксированный ([Издатель](#издатель)).

Серверу ресурсов на Spring Boot достаточно издателя; он получает ключ из `jwks_uri` и проверяет им каждый токен доступа:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: http://localhost:1080
          audiences: orders-api
```

## Получение токена для сервиса

Сервис, который вызывает API заказов от своего имени, использует грант client credentials. Запросите scope, и токен
доступа его понесёт:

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

`id_token` нет, потому что scope не включает `openid`. Токен доступа — это JWT; декодируйте его полезную нагрузку, чтобы
увидеть утверждения, которые проверяет API:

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

Запрос без `scope` получает `scopes` провайдера, здесь все четыре. Запрос с любым другим `grant_type` или без него
обрабатывается так же: точка токенов проверяет только гранты authorization code и device code.

## Вход пользователя

Веб-приложение выполняет вход пользователя через грант authorization code, как показывает диаграмма в начале страницы.
Визиту браузера на `/authorize` страница входа не нужна: сервер сразу отвечает перенаправлением на `redirect_uri` с новым
кодом и полученным `state`. Именно этот код нужно обменять на `/token`.

Этот блок играет и браузер, и приложение. Он использует PKCE с методом `S256`; verifier и его challenge — пример из
RFC 7636:

```bash
VERIFIER=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
CHALLENGE=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM

# браузер: GET /authorize, код берём из перенаправления
LOCATION=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:1080/authorize?response_type=code\
&client_id=shop-web&redirect_uri=http://localhost:3000/callback&scope=openid%20email\
&state=st-81&nonce=nc-27&code_challenge=$CHALLENGE&code_challenge_method=S256")
echo "$LOCATION"
CODE=$(echo "$LOCATION" | sed 's/.*code=\([^&]*\).*/\1/')

# приложение: обменивает код и декодирует id_token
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

`id_token` предназначен клиенту, `shop-web`, и несёт `nonce` из запроса авторизации; `at_hash` связывает его с токеном
доступа, выданным вместе с ним. В ответе есть также `access_token` для `orders-api` и `refresh_token`.

Точка токенов применяет к обмену те же правила, что настоящий провайдер, так что ошибка в потоке вашего приложения
проявится и здесь. Каждое из следующего получает `400` с `invalid_grant`:

- код неизвестен, уже обменян или старше 60 секунд;
- `redirect_uri` не тот, что отправил запрос авторизации;
- нет `code_verifier`, хотя запрос авторизации отправил `code_challenge`, или он ему не соответствует (`plain` сравнивает
  их как есть; `S256`, метод по умолчанию, сравнивает challenge с хешем SHA-256 от verifier).

Сам `/authorize` отвечает `400`, если `redirect_uri` отсутствует, и перенаправляет с `error=unsupported_response_type`,
если `response_type` — не `code`.

### Обновление токенов

Гранты authorization code и device возвращают `refresh_token`. Обменяйте его на новые токены грантом `refresh_token`; в
ответе будет новый refresh-токен. Сервер не ищет refresh-токен, поэтому принимается любое значение:

```bash
curl -s -X POST http://localhost:1080/token -d 'grant_type=refresh_token&refresh_token=mock-refresh-0d7479be'
```

## Вход устройства

Телевизор или консольная утилита без браузера использует грант device authorization (RFC 8628). Она запрашивает код
устройства, показывает пользователю `user_code` и `verification_uri` и опрашивает точку токенов, пока пользователь не
подтвердит. Страницы подтверждения нет: `deviceCodePendingPolls` провайдера говорит, на сколько опросов ответят
`authorization_pending`, прежде чем устройство будет подтверждено. Создайте провайдер, который заставляет устройство
ждать два опроса:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-tv",
  "subject": "ada",
  "deviceCodePendingPolls": 2
}'
```

Затем запустите поток и опросите трижды:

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

Ответ device authorization выглядит так; код пользователя состоит из восьми букв алфавита без гласных, в двух группах по
четыре:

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

Сервер ничего не отдаёт по `/device`: этот URI нужен вашей утилите, чтобы показать его. При `deviceCodePendingPolls` по
умолчанию, `0`, токены приходят на первый же опрос. Код устройства даёт токены один раз; после этого, и через 300 секунд
после выдачи, точка токенов отвечает `400` с `expired_token`. Сервер не заставляет устройство соблюдать `interval`: он
отвечает на каждый опрос сразу.

## Проверка, отзыв и выход

Провайдер отвечает и на вызовы, которые сервер ресурсов или приложение делает про токен, который у него на руках. Создайте
провайдер магазина заново, это заменит провайдер из примера с устройством:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{
  "clientId": "shop-web",
  "audience": "orders-api",
  "subject": "ada",
  "scopes": ["openid", "profile", "email", "orders:read"],
  "additionalClaims": { "name": "Ada Lovelace", "email": "ada@example.com", "email_verified": true }
}'
```

Затем проведите токен через userinfo, интроспекцию и отзыв:

```bash status=200,200,200,200,200,401
TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)

# userinfo: утверждения пользователя для действительного bearer-токена
curl -s http://localhost:1080/userinfo -H "Authorization: Bearer $TOKEN"

# интроспекция (RFC 7662): активен, вместе с утверждениями токена
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c '{active, sub, aud}'

# отзыв (RFC 7009), затем оба вызова снова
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

- **`/userinfo`** отвечает `sub` токена и всеми дополнительными утверждениями. Без заголовка `Authorization: Bearer`
  отвечает `401` с `WWW-Authenticate: Bearer`; с неактивным токеном — `401` с
  `WWW-Authenticate: Bearer error="invalid_token", ...` и `{"error":"invalid_token"}`.
- **`/introspect`** проверяет переданный токен: непрозрачный токен ищется, JWT проверяется по ключу провайдера и своим
  `exp`, `nbf` и `iat` (с допуском в 60 секунд). Активный токен отвечает `active: true` и своими утверждениями; любой
  другой (неизвестный, просроченный, отозванный, подделанный, подписанный другим ключом) — только
  `{"active": false}`. Запрос без `token` получает `400` с `invalid_request`.
- **`/revoke`** отвечает `200` с пустым телом, каким бы ни был токен, и с этого момента токен не активен.

`/logout` завершает сессию. Если указан `post_logout_redirect_uri`, перенаправляет туда, добавляя полученный `state`; если
нет, отвечает `200` с короткой HTML-страницей:

```bash
curl -s -i 'http://localhost:1080/logout?post_logout_redirect_uri=http://localhost:3000/&state=st-90' | head -2
```

```text
HTTP/1.1 302 Found
location: http://localhost:3000/?state=st-90
```

## Требование аутентификации клиента

По умолчанию точка токенов отвечает любому. Задайте `enforceClientAuthentication`, чтобы она проверяла учётные данные
клиента, `clientId` и `clientSecret`, переданные любым из способов, которые допускает OAuth 2.0: заголовком
`Authorization: Basic` (`client_secret_basic`) или параметрами формы `client_id` и `client_secret`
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

Первый запрос ниже аутентифицируется заголовком Basic, второй — параметрами формы; третий не отправляет учётных данных:

```bash status=200,200,401
curl -s -o /dev/null -u shop-web:shop-web-secret -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
curl -s -o /dev/null -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=shop-web&client_secret=shop-web-secret'
curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials'
```

```text
{"error":"invalid_client","error_description":"client authentication failed"}
```

Отсутствующие или неверные учётные данные получают `401` с этим телом и заголовком `WWW-Authenticate: Basic`. Если в
конфигурации нет `clientSecret`, секрет — `mock-client-secret`.

## Выдача непрозрачных токенов доступа

Некоторые провайдеры выдают токены доступа, которые являются ссылками, а не JWT, и API узнают о них только через
интроспекцию. Задайте `opaqueAccessToken`, чтобы выдавать такие токены; `id_token` остаётся подписанным JWT:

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

Непрозрачный токен активен, пока не истечёт срок, его не отзовут или сервер не сбросят. Такой провайдер интроспектирует
только свои непрозрачные токены: JWT у него не активен.

## Проверка путей отказа

Три настройки заставляют провайдер выдавать токены, которые ваш код обязан отвергнуть, так что можно проверить, что он их
отвергает. Каждая применяется ко всем токенам, которые выдаёт провайдер:

| Настройка | Что не так с токенами |
| --- | --- |
| `issueExpiredToken` | `exp` на час в прошлом |
| `wrongIssuer` | `iss` — это издатель с добавленным `/wrong`, поэтому он не совпадает с документом обнаружения |
| `tamperedSignature` | первый символ подписи изменён, поэтому она не проверяется по JWKS (непрозрачный токен доступа остаётся как есть) |

Тестируемое API должно отвечать `401` на каждый из этих токенов. Сам провайдер просроченный токен не принимает:

```bash status=201,200,200
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/oidc -d '{"issueExpiredToken": true}'

TOKEN=$(curl -s -X POST http://localhost:1080/token -d 'grant_type=client_credentials' | jq -r .access_token)
curl -s -X POST http://localhost:1080/introspect -d "token=$TOKEN" | jq -c .
```

```text
{"active":false}
```

Чтобы токены одного теста не проходили, а следующего проходили, создайте провайдер заново с изменённой настройкой; что при
этом заменяется, сказано в следующем разделе.

## Как работает провайдер

### Один провайдер за раз

Каждый `PUT /mockserver/oidc` добавляет свои девять ожиданий под теми же фиксированными `id`, поэтому второй вызов
заменяет ожидания первого провайдера, а документ обнаружения описывает самый новый. Коды, коды устройств, непрозрачные
токены и отзывы хранятся на сервере до [сброса](clearing-and-resetting.md), который удаляет и провайдер с его
ожиданиями; после него `/.well-known/openid-configuration` отвечает `404`. Сервер хранит не более 10 000 кодов, кодов
устройств, непрозрачных токенов и отзывов каждого вида, сначала отбрасывая самые старые.

### Ключ подписи

Без ключевого материала сервер при каждом вызове генерирует пару ключей для `signingAlgorithm` со случайным
идентификатором ключа (`kid`). Клиент, закэшировавший JWKS от прежнего провайдера, тогда встретит незнакомый ключ. Чтобы
сохранить один и тот же ключ между вызовами и перезапусками сервера, задайте его вместе с фиксированным `keyId`:

- `jwkJson`: закрытый JWK, RSA или EC, в виде JSON-строки. Если `keyId` не задан, используется его `kid`.
- `privateKeyPem`: закрытый ключ в PEM; вместе с `certificatePem` публикуется ключ из сертификата. Для ключа EC или RSA
  без параметров CRT сертификат обязателен.

Ключ должен подходить алгоритму: RSA для `RS256`, `RS384` и `RS512`, EC на соответствующей кривой для `ES256` (P-256),
`ES384` (P-384) и `ES512` (P-521). Ключ другого вида, JWK только с открытой частью или другой алгоритм (`HS256`)
отклоняются с `400` и сообщением о причине.

### Издатель

Когда `issuer` не задан, каждая точка, которая его называет (документ обнаружения, `iss` каждого токена, verification URI
кода устройства), строит его по запросу: `https` за прокси, который присылает `X-Forwarded-Proto: https`, или если запрос
пришёл по TLS, иначе `http`; затем заголовок `Host` запроса. Без заголовка `Host` это `http://localhost:1080`. Заданный
`issuer` используется как есть, без завершающего `/`.

### Что несут токены

| Утверждение | Токен доступа | ID-токен |
| --- | --- | --- |
| `iss` | издатель | издатель |
| `sub` | `subject` | `subject` |
| `aud` | `audience` | `clientId` |
| `iat`, `nbf` | время выдачи | время выдачи |
| `exp` | `iat` плюс `tokenExpirySeconds` | то же |
| `scope` | выданный scope | — |
| `client_id` | `clientId` | — |
| `nonce` | — | `nonce` запроса авторизации, если он его прислал |
| `at_hash` | — | левая половина хеша токена доступа (SHA-256, -384 или -512, по алгоритму) |
| каждая запись `additionalClaims` | да | да |

ID-токен выдаётся, только если выданный scope включает `openid`. Выданный scope — тот, который запросили (параметр формы
`scope` либо запрос авторизации или устройства), иначе `scopes` провайдера. Ответ с токенами несёт `token_type` `Bearer`,
`expires_in`, `scope`, а для грантов authorization code, device code и refresh token — `refresh_token`. Ответы с токенами
несут `cache-control: no-store`.

## Конфигурация

Тело `PUT /mockserver/oidc`; все поля необязательны. Схема есть в [справочнике API](api.md).

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `issuer` | из запроса | URL издателя ([Издатель](#издатель)) |
| `subject` | `mock-user` | пользователь: `sub` в токенах и userinfo |
| `clientId` | `mock-client` | клиент: `aud` ID-токена, `client_id` токена доступа |
| `clientSecret` | `mock-client-secret` | секрет, который проверяет `enforceClientAuthentication` |
| `audience` | `mock-audience` | `aud` токена доступа |
| `scopes` | `["openid", "profile", "email"]` | scope, выдаваемый, когда запрос его не называет; также `scopes_supported` |
| `tokenExpirySeconds` | `3600` | срок жизни токенов: `expires_in` и `exp` после `iat` |
| `additionalClaims` | нет | утверждения, добавляемые в оба токена и в userinfo |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` или `ES512` |
| `jwkJson` | генерируется | ключ подписи как закрытый JWK ([Ключ подписи](#ключ-подписи)) |
| `privateKeyPem`, `certificatePem` | генерируется | ключ подписи в PEM и его сертификат |
| `keyId` | `kid` из JWK, иначе случайный | `kid` ключа и каждого токена |
| `jwksPath` | `/.well-known/jwks.json` | путь точки JWKS |
| `authorizePath` | `/authorize` | путь точки авторизации |
| `tokenPath` | `/token` | путь точки токенов |
| `userinfoPath` | `/userinfo` | путь точки userinfo |
| `introspectPath` | `/introspect` | путь точки интроспекции |
| `revokePath` | `/revoke` | путь точки отзыва |
| `deviceAuthorizationPath` | `/device_authorization` | путь точки авторизации устройства |
| `deviceCodePendingPolls` | `0` | опросы, на которые отвечают `authorization_pending`, прежде чем устройство подтверждено |
| `enforceClientAuthentication` | `false` | проверять учётные данные клиента на точке токенов |
| `opaqueAccessToken` | `false` | выдавать токены доступа-ссылки, проверяемые интроспекцией |
| `issueExpiredToken` | `false` | выдавать токены с истёкшим `exp` |
| `wrongIssuer` | `false` | выдавать токены, у которых `iss` не совпадает с документом обнаружения |
| `tamperedSignature` | `false` | выдавать токены, подпись которых не проверяется |

## Ошибки, которыми отвечают точки

| Точка | Когда | Статус | Тело или заголовок |
| --- | --- | --- | --- |
| `PUT /mockserver/oidc` | неизвестный `signingAlgorithm` или ключ, который нельзя прочитать или который ему не подходит | `400` | причина, текстом |
| `/authorize` | нет `redirect_uri` | `400` | `invalid_request` |
| `/authorize` | `response_type` не `code` | `302` | `error=unsupported_response_type` в перенаправлении |
| `/token` | аутентификация клиента обязательна и не пройдена | `401` | `invalid_client`, `WWW-Authenticate: Basic` |
| `/token` | неверный код, `redirect_uri` или verifier PKCE | `400` | `invalid_grant` |
| `/token` | устройство ещё не подтверждено | `400` | `authorization_pending` |
| `/token` | код устройства неизвестен, использован или просрочен | `400` | `expired_token` |
| `/userinfo` | нет bearer-токена | `401` | `WWW-Authenticate: Bearer` |
| `/userinfo` | токен неактивен | `401` | `invalid_token` |
| `/introspect` | нет параметра `token` | `400` | `invalid_request` |

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| писать ответы провайдера самому или имитировать одну точку провайдера | [OAuth2](oauth2.md) |
| имитировать вместо этого провайдера идентификации SAML | [SAML](../../../guide/saml.md) |
| запускать сервер для каждого прогона тестов на порту, который выберет Docker | [Testcontainers](../../../guide/testcontainers.md) |
| создать провайдер из дашборда | [Дашборд](dashboard.md) |
