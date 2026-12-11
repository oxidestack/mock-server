# Имитация потоков OAuth2

<!-- languages:begin -->
[English](../../../guide/oauth2.md) · **Русский** · [中文](../../zh/guide/oauth2.md) · [Español](../../es/guide/oauth2.md)
<!-- languages:end -->
<!-- translation of docs/guide/oauth2.md: e1bb3f115744 -->

Код, который вызывает API под защитой OAuth2, сначала просит у сервера авторизации токен доступа, а затем отправляет этот
токен с каждым вызовом. На этой странице обе стороны имитируются обычными ожиданиями, так что ваши тесты сами решают,
какой токен выдан, какие вызовы он открывает и когда он истекает или отвергается.

Ожидания дают вручную любой токен, любое утверждение (claim) и любую ошибку — именно это нужно тесту неудачных путей. Если
тестируемый код получает документ обнаружения и проверяет подписи токенов по набору ключей, короче путь через
[встроенный провайдер OpenID Connect](../../../guide/oidc-provider.md): один вызов поднимает провайдер целиком, а токены подписаны
ключом, который он публикует.

```mermaid
sequenceDiagram
    accTitle: Сервис получает токен, а затем вызывает с ним API
    accDescr: И сервер авторизации, и API склада — ожидания на одном и том же mock-server.
    participant C as Тестируемый код
    participant M as mock-server
    C->>M: POST /oauth/token (client credentials)
    M-->>C: 200, access_token wh-token-1
    C->>M: GET /inventory/42, Authorization: Bearer wh-token-1
    M-->>C: 200, остаток на складе
```

Примеры построены вокруг склада. Фоновый сервис `warehouse-sync` читает остатки из API склада, `GET /inventory/42`, с
токеном, который получает для себя. Веб-приложение `warehouse-web` входит от имени сотрудников и действует за них. Сервер
авторизации и API находятся на сервере из [Начала работы](../../../guide/getting-started.md), по адресу `localhost:1080`; направьте на
него URL токена и базовый URL API в коде.

## Получите токен для сервиса

Сервис, за которым не стоит пользователь, использует тип разрешения **client credentials**: он отправляет собственные
`client_id` и `client_secret` на конечную точку токена в виде формы и получает токен доступа. Сопоставьте форму с
сопоставителем тела `PARAMETERS` и ответьте токеном:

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

Запрос токена, который отправляет сервис, теперь получает токен:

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

Тело ответа, заданное как объект JSON, отправляется как JSON, с добавленным `Content-Type: application/json; charset=utf-8`.
Сопоставитель формы читает тело как поля формы в URL-кодировке, декодирует их и требует, чтобы каждое из перечисленных
полей присутствовало с подходящим значением; порядок полей, другие поля и `Content-Type` запроса не важны. Запрос без
`client_secret` или с другим секретом не совпадает, и сервер отвечает на него `404`.

### Если клиент передаёт учётные данные в заголовке

Многие библиотеки OAuth2 отправляют учётные данные клиента как HTTP Basic-аутентификацию, `Authorization: Basic` и
`client_id:client_secret` в Base64, а в теле передают только тип разрешения. Сопоставляйте этот заголовок вместо полей
формы:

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

`d2FyZWhvdXNlLXN5bmM6czNjcmV0` — это `warehouse-sync:s3cret` в Base64 (`printf 'warehouse-sync:s3cret' | base64`), так что
`curl -u` отправляет именно такой заголовок:

```bash
curl -i -u warehouse-sync:s3cret -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials'
```

### Ответьте на запрос более узкой области доступа

Клиент, которому нужно меньше, чем всё, отправляет поле `scope`. Его запрос совпадает и с первым ожиданием, чей
сопоставитель `scope` не упоминает, поэтому дайте более узкому ответу больший `priority`: сервер берёт подходящее
ожидание с наибольшим приоритетом.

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

Ответ — `wh-read-token`. Область из нескольких значений — это одно поле, значения разделены пробелами
(`"scope": ["inventory:read inventory:write"]`); форма отправляет пробел как `+` или `%20`, и подходит любой вариант.

## Защитите API токеном

Ожидания API решают, какие токены его открывают. Трёх из них хватает для большинства тестов: правильный токен получает
остаток на складе, запрос без заголовка `Authorization` получает `401`, а запрос с любыми другими учётными данными
получает `401` с `error="invalid_token"`.

```mermaid
flowchart TD
    accTitle: Как ожидания API склада отвечают на GET
    R[GET /inventory/42] --> H{Заголовок Authorization?}
    H -->|нет| U[401, нет токена]
    H -->|Bearer wh-token-1| OK[200, остаток на складе]
    H -->|что-то другое| I[401, invalid_token]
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

С токеном, без заголовка и с другим токеном:

```bash status=200,401,401
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wh-token-1'
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer stolen-token'
```

`!` отрицает то, что идёт после него. В имени заголовка `"!Authorization": [".*"]` совпадает с запросом, у которого нет
заголовка `Authorization`. В значении `["!Bearer wh-token-1"]` совпадает с запросом, у которого в заголовке
`Authorization` что-то другое. Чтобы открыть API для любого bearer-токена, а не для одного, сопоставьте значение с
регулярным выражением, `["Bearer .+"]`.

> [!WARNING]
> `"!Authorization": ["Bearer .+"]` не означает «нет bearer-токена». Оно отрицает только имя, поэтому совпадает с запросом,
> у которого есть *другой* заголовок со значением, подходящим под `Bearer .+`; запрос без заголовка `Authorization` или с
> учётными данными `Basic` ему не соответствует. Используйте две формы выше.

### Ответьте по тому, что разрешает токен

Токен-JWT несёт области доступа и субъекта как утверждения. Сопоставитель `jwt` читает токен из заголовка `Authorization`
после префикса `Bearer ` и сопоставляет его утверждения, каждое — точным значением или регулярным выражением. Здесь токен,
в утверждении `scope` которого есть `inventory:write`, может обновлять товар 42, а любой другой bearer-токен получает
`403` с `error="insufficient_scope"`:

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

Это показывают два неподписанных тестовых токена: первый несёт `"scope": "inventory:read inventory:write"`, второй —
`"scope": "inventory:read"`.

```bash status=204,403
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtYW5hZ2VyLTIiLCJzY29wZSI6ImludmVudG9yeTpyZWFkIGludmVudG9yeTp3cml0ZSJ9.c2ln'
curl -i -X PUT http://localhost:1080/inventory/42 -H 'Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwaWNrZXItNyIsInNjb3BlIjoiaW52ZW50b3J5OnJlYWQifQ.c2ln'
```

Сопоставитель не проверяет подпись токена: он маршрутизирует запросы в тесте, а не аутентифицирует их. Запрос без токена
или с токеном, не являющимся JWT, ему не соответствует. Кроме `claims`, он сопоставляет `issuer` (утверждение `iss`),
`audience` (`aud`) и `algorithm` (`alg` заголовка), а другой заголовок или схему читает через `header` и `scheme`;
весь сопоставитель описан в [Создании ожиданий](creating-expectations.md).

## Вход пользователя через поток authorization code

Веб-приложение входит от имени пользователя с типом разрешения **authorization code**. Браузер идёт на конечную точку
`/authorize` сервера авторизации, а тот возвращает его на `redirect_uri` приложения с одноразовым `code`; затем
приложение обменивает код на токены на конечной точке токена. Публичный клиент, не способный хранить секрет, такой как
`warehouse-web`, добавляет **PKCE**: на первом шаге он отправляет хэш случайного `code_verifier` как `code_challenge`, а на
втором — сам verifier.

```mermaid
sequenceDiagram
    accTitle: Поток authorization code с PKCE против mock-server
    participant B as Браузер
    participant A as warehouse-web
    participant M as mock-server
    A->>B: перенаправление на /authorize, с code_challenge и state
    B->>M: GET /authorize?response_type=code&...
    M-->>B: 302 на /callback?code=wc-code-1&state=...
    B->>A: GET /callback?code=wc-code-1&state=...
    A->>M: POST /oauth/token, code и code_verifier
    M-->>A: 200, токены доступа, обновления и ID
```

Примеры этого раздела и следующего начинаются с пустого сервера:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Конечная точка авторизации отвечает перенаправлением, которое несёт `state`, присланный приложением, чтобы приложение его
приняло. Шаблон ответа Velocity копирует `state` из запроса в заголовок `Location`; `$!` ничего не пишет, если в запросе
нет `state`:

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

Challenge различается при каждом запуске, поэтому сопоставитель принимает любое 43-символьное значение Base64url — длину
challenge S256. Запрос браузера перенаправляется с кодом и его собственным `state`:

```bash
curl -i 'http://localhost:1080/authorize?response_type=code&client_id=warehouse-web&redirect_uri=https%3A%2F%2Fwarehouse.example.com%2Fcallback&code_challenge_method=S256&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=af0ifjsldkj'
```

```text
HTTP/1.1 302 Found
Location: https://warehouse.example.com/callback?code=wc-code-1&state=af0ifjsldkj
connection: keep-alive
content-length: 0
```

Конечная точка токена обменивает этот код. Verifier тоже меняется при каждом запуске, поэтому он сопоставляется по
допустимым символам и длине, от 43 до 128:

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

Конфиденциальный клиент, серверное приложение с секретом, отправляет `client_secret` ещё одним полем формы или как
учётные данные Basic, как в разделе [Получите токен для сервиса](#получите-токен-для-сервиса); добавьте его в
сопоставитель.

Эти ожидания не проверяют, что хэш verifier равен challenge, а `wc-id-token-1` — заглушка, а не JWT. Если приложение
проверяет что-то из этого, используйте [встроенный провайдер OpenID Connect](../../../guide/oidc-provider.md): он проверяет пару PKCE и
подписывает настоящие ID-токены.

## Обновите истёкший токен

Токены доступа истекают, и приложение меняет свой **refresh token** на новый. Чтобы проверить этот путь, сделайте так,
чтобы API один раз отверг первый токен, ответьте на обновление и примите новый токен. Многие серверы ещё и **ротируют**
refresh-токены: ответ несёт новый refresh-токен, а старый перестаёт работать. `times` задаёт это поэтапно: обновление
удаётся один раз, а ожидание после него отвечает `invalid_grant` на любое последующее использование `wc-refresh-1`.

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

Вызовы приложения по порядку: истёкший токен отвергнут, обновление удалось, новый токен читает остаток на складе, а
второе обновление со старым refresh-токеном завершается ошибкой:

```bash status=401,200,200,400
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-1'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
curl -i http://localhost:1080/inventory/42 -H 'Authorization: Bearer wc-access-2'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=refresh_token&refresh_token=wc-refresh-1&client_id=warehouse-web'
```

Последний ответ — то, что видит приложение, когда сессия пользователя окончена насовсем; обычная реакция — отправить
пользователя входить заново.

## Проверьте, что отправил код

Сервер записывает каждый запрос, поэтому тест может проверить, что приложение отправило как серверу авторизации, так и
API. Эта проверка убеждается, что приложение обменяло свой код ровно один раз и отправило с ним verifier PKCE:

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
// не меньше одного раза и не больше одного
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

Та же проверка с `"grant_type": ["refresh_token"]` и `"atMost": 1` ловит приложение, которое обновляет токен чаще, чем
нужно; здесь она завершается ошибкой `406`, потому что приложение выше обновило токен дважды. [Проверка](../../../guide/verification.md)
описывает подсчёт, последовательности и ожидание запроса, который придёт позже.

## Выдавайте каждому запросу свой токен

Фиксированный токен проще всего проверять. Когда параллельно идущие тесты не должны делить один токен или код проверяет
время выдачи токена, токен строится для каждого запроса шаблоном ответа. `$uuid` — новый случайный UUID при каждом
запросе, а `$now_epoch` — текущее время в секундах с 1970 года. Замените фиксированный ответ client credentials:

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

В шаблонах Mustache те же значения доступны как `{{uuid}}` и `{{now_epoch}}`. Шаблон `JAVASCRIPT` принимается при
создании ожидания, но в этом сервере нет движка JavaScript: подходящий ему запрос получает ответ `500` с заголовком
`x-mockserver-template-error: true`. Используйте Velocity или Mustache.
[Шаблоны ответов](../../../guide/response-templates.md) перечисляют все переменные и то, что шаблон может прочитать из запроса.

## Имитируйте ошибки сервера авторизации

Конечная точка токена отвергает запрос статусом и телом JSON, в поле `error` которого названа причина. Вот те, которые
приложению нужно обрабатывать чаще всего:

| `error` | Статус | Когда его отправляет настоящий сервер |
| --- | --- | --- |
| `invalid_client` | `401` | неверны id или секрет клиента |
| `invalid_grant` | `400` | код или refresh-токен истёк, использован или неизвестен |
| `unsupported_grant_type` | `400` | сервер не предлагает такой тип разрешения |
| `invalid_scope` | `400` | клиент запросил область, которой ему иметь нельзя |
| `invalid_request` | `400` | отсутствует обязательное поле |

Каждая — одно ожидание. Начните с пустого сервера, затем добавьте три:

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

Неверный секрет, дважды использованный код и тип разрешения password:

```bash status=401,400,400
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=guess'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=authorization_code&code=wc-code-used&client_id=warehouse-web'
curl -i -X POST http://localhost:1080/oauth/token -d 'grant_type=password&username=picker-7&password=secret'
```

Сбой, который случается лишь иногда, например конечная точка токена, которая один раз отвечает `503`, а затем
восстанавливается, задаётся через `times` и `priority`, как в разделе [Как сервер выбирает ответ](../../../guide/getting-started.md).

## Отдавайте discovery, JWKS и userinfo

Клиент OpenID Connect обычно начинает с чтения **документа обнаружения** провайдера,
`/.well-known/openid-configuration`, где названы все остальные конечные точки. Отдайте его с каждым URL, указывающим на
этот сервер, чтобы последующие вызовы клиента тоже приходили сюда:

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

`issuer` должен быть адресом, с которым настроен клиент, тем, по которому он читает документ; клиент, который работает в
контейнере и обращается к серверу под другим именем, требует здесь это имя.

Набор ключей по адресу `jwks_uri` перечисляет открытые ключи, которыми подписаны ID-токены. Клиенту, которому нужно лишь
чтобы конечная точка существовала, подойдёт любой корректный ключ:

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

Конечная точка userinfo возвращает утверждения вошедшего пользователя вызывающему с bearer-токеном:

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
> Клиенту, который проверяет подписи ID-токенов, нужен набор ключей, чей закрытый ключ подписал токены. Чем генерировать
> пару ключей и подписывать токены самому, используйте встроенный провайдер ниже.

### Поднимите весь провайдер одним вызовом

`PUT /mockserver/oidc` создаёт на этом сервере полный провайдер OpenID Connect: конечные точки discovery, набора ключей,
токена, авторизации, userinfo, интроспекции, отзыва, выхода и авторизации устройства, с токенами, подписанными ключом,
который провайдер генерирует и публикует. Его конечные точки — тоже ожидания, добавленные после тех, что уже есть на
сервере, и отвечает первое совпадение; сначала очистите созданные вручную, иначе они ответят вместо него:

```bash
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/.well-known/.*" }'
curl -i -X PUT http://localhost:1080/mockserver/clear -d '{ "path": "/userinfo" }'
curl -i -X PUT http://localhost:1080/mockserver/oidc -d '{}'
```

Его конечная точка токена — `/token`, а его токены проверяются по его набору ключей:

```bash
curl -s -X POST http://localhost:1080/token \
  -d 'grant_type=client_credentials&client_id=warehouse-sync&client_secret=s3cret&scope=inventory:read'
curl -s http://localhost:1080/.well-known/jwks.json
```

[Имитация провайдера OIDC / OAuth2](../../../guide/oidc-provider.md) описывает его конечные точки, утверждения, ключи и алгоритмы
подписи, а также переключатели, из-за которых он отвергает запросы.

## Как работает сопоставление

Поля, которые использует эта страница, — все часть `httpRequest` ожидания:

| Что сопоставить | Что написать | Совпадает с |
| --- | --- | --- |
| поля формы запроса токена | `"body": { "type": "PARAMETERS", "parameters": { "grant_type": ["client_credentials"] } }` | тело в URL-кодировке с каждым из перечисленных полей; другие поля, их порядок и `Content-Type` игнорируются |
| поле по шаблону | `"code_verifier": ["[A-Za-z0-9._~-]{43,128}"]` | значение, которому регулярное выражение соответствует целиком |
| поле с любым другим значением | `"client_secret": ["!s3cret"]` | поле присутствует с другим значением |
| один точный токен | `"headers": { "Authorization": ["Bearer wh-token-1"] }` | это значение заголовка |
| любой bearer-токен | `"headers": { "Authorization": ["Bearer .+"] }` | непустой bearer-токен |
| нет заголовка `Authorization` | `"headers": { "!Authorization": [".*"] }` | запрос без этого заголовка |
| учётные данные, отличные от токена | `"headers": { "Authorization": ["!Bearer wh-token-1"] }` | заголовок присутствует с другим значением |
| учётные данные клиента Basic | `"headers": { "Authorization": ["Basic d2FyZWhvdXNlLXN5bmM6czNjcmV0"] }` | `client_id:client_secret` в Base64 |
| параметр запроса `/authorize` | `"queryStringParameters": { "client_id": ["warehouse-web"] }` | декодированный параметр; остальные игнорируются |
| утверждения JWT | `"jwt": { "claims": { "scope": ".*inventory:write.*" } }` | bearer-JWT, чьи утверждения совпадают; подпись не проверяется |

Поля сопоставителя `jwt`:

| Поле | Совпадает с | По умолчанию |
| --- | --- | --- |
| `claims` | каждое названное утверждение, по точному значению или регулярному выражению; `!` отрицает | нет |
| `issuer` | утверждение `iss` | не проверяется |
| `audience` | утверждение `aud` | не проверяется |
| `algorithm` | `alg` заголовка токена | не проверяется |
| `header` | заголовок запроса, из которого читается токен | `authorization` |
| `scheme` | префикс перед токеном в этом заголовке | `Bearer` |

Утверждение, издатель, аудитория или алгоритм, которых нет в токене, не совпадают, если только критерий не отрицается
(`"!admin"`): отрицаемый критерий совпадает, когда значения нет.

Когда запросу соответствует несколько ожиданий, отвечает то, у которого наибольший `priority`, а при равных приоритетах —
самое старое. `times` ограничивает, сколько раз ожидание отвечает; когда оно исчерпано, отвечает следующее подходящее.

## Куда идти дальше

| Чтобы | Читайте |
| --- | --- |
| поднять провайдер с подписанными, проверяемыми токенами | [Имитация провайдера OIDC / OAuth2](../../../guide/oidc-provider.md) |
| сопоставлять что-либо ещё в запросе | [Создание ожиданий](creating-expectations.md) |
| строить ответы из запроса | [Шаблоны ответов](../../../guide/response-templates.md) |
| отдавать конечную точку токена по HTTPS | [HTTPS и TLS](../../../guide/tls.md) |
| дать браузерному приложению вызывать конечную точку токена с другого origin | [CORS](cors.md) |
| требовать JWT на собственном REST API сервера | [Аутентификация control plane](control-plane-auth.md) |
