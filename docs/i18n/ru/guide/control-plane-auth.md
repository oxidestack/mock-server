# Аутентификация control plane

<!-- languages:begin -->
[English](../../../guide/control-plane-auth.md) · **Русский** · [中文](../../zh/guide/control-plane-auth.md) · [Español](../../es/guide/control-plane-auth.md)
<!-- languages:end -->
<!-- translation of docs/guide/control-plane-auth.md: d7c5ced285c9 -->

<!-- example-env: MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read -->

По умолчанию любой, кто может достучаться до порта сервера, может создавать ожидания, читать каждый записанный запрос и
сбрасывать сервер. Для сервера на вашем ноутбуке, который живёт ровно столько, сколько идёт прогон тестов, это
подходит. Сервер, общий для команды или доступный с других машин, должен спрашивать, кто обращается к его собственному API
(**control plane**, все пути под `/mockserver/`), и что разрешено каждому вызывающему. Эта страница настраивает это, а затем
перечисляет параметры, которые защищают остальное в общем сервере.

В примерах используется общий тестовый сервер команды: конвейер CI, пользователь `ci`, загружает ожидания и сбрасывает
сервер; разработчики, пользователь `viewer`, могут только смотреть, что он записал.

```mermaid
flowchart TD
    accTitle: Проверки, которые проходит запрос к control plane
    accDescr: Запрос под /mockserver/ проверяется по источнику (Origin) в браузере, затем по учётным данным, затем по роли вызывающего, прежде чем сервер его обработает.
    R["PUT /mockserver/expectation"] --> O{"Отправлен страницей браузера, которой сервер не доверяет?"}
    O -->|да| F1["403 Forbidden"]
    O -->|нет| A{"Есть действительный сертификат, токен или пароль?"}
    A -->|нет| U["401 Unauthorized"]
    A -->|да| Z{"Разрешает ли роль вызывающего эту операцию?"}
    Z -->|нет| F2["403 Forbidden"]
    Z -->|да| H["Сервер обрабатывает запрос"]
```

Первая проверка, по `Origin` браузера, включена всегда: её описывает страница [CORS](cors.md). Две другие выключены, пока вы
не включите их, как показано ниже. Запросы вашего кода к имитируемым путям (**data plane**) не проходят ни одной из них.

## Требовать пароль для API

Базовая аутентификация HTTP Basic настраивается быстрее всего: имя пользователя и пароль, которые может отправить любой
HTTP-клиент и браузер. Сам пароль сервер не хранит, только его хеш. Создайте хеш для каждого пользователя с помощью
`htpasswd`:

```sh nocheck
htpasswd -nbB -C 12 ci 'tea-for-two'
```

```text
ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi
```

Запустите сервер с пользователями, разделёнными `;`. Третье поле каждого, после хеша, необязательное: оно называет группы,
к которым относится пользователь, а их использует раздел [Назначить каждому вызывающему роль](#назначить-каждому-вызывающему-роль).

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
  -e 'MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers' \
  -e MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true \
  -e MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read \
  quay.io/oxidestack/mock-server:9.4.0
```

Сервер принимает учётные данные Basic только по HTTPS, который он обслуживает на том же порту, что и HTTP. Создайте
ожидание от имени `ci`; `-k` принимает собственный сертификат сервера (как вместо этого ему доверять, рассказывает страница
[HTTPS и TLS](tls.md)):

```bash status=201
curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Без учётных данных запрос отклоняется с `401` и требованием аутентификации, поэтому браузер, открывающий дашборд по HTTPS,
запрашивает имя пользователя и пароль:

```bash status=401
curl -ski -X PUT https://localhost:1080/mockserver/reset
```

```text
HTTP/2 401
www-authenticate: Basic realm="MockServer control plane", charset="UTF-8"
content-type: text/plain; charset=utf-8

Unauthorized for control plane - no basic authorization header found
```

Те же учётные данные по обычному HTTP тоже отклоняются, без требования аутентификации, чтобы браузер никогда не отправлял
пароль в незашифрованном виде:

```bash status=401
curl -s -u 'ci:tea-for-two' -X PUT http://localhost:1080/mockserver/reset
```

```text
Unauthorized for control plane - basic authentication requires TLS
```

Имитируемые пути остаются открытыми; вашему тестируемому коду учётные данные не нужны:

```bash
curl -s http://localhost:1080/inventory/42
```

### Из тестового кода

Каждый клиент отправляет учётные данные с каждым запросом к control plane и по WebSocket, которые он открывает для обратных
вызовов и точек останова. Подключайтесь по TLS, как требует сервер:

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

### Что сервер делает с паролями

- **Только хеши.** Пароль открытым текстом отклоняется, как и неизвестный формат хеша: bcrypt (`$2y$`, `$2b$`, `$2a$`, из
  `htpasswd -B`), argon2 (`$argon2id$`, `$argon2i$`, `$argon2d$`, из инструмента `argon2`) или PBKDF2 (`$pbkdf2-sha256$`,
  `$pbkdf2-sha512$`, из passlib Python).
- **Разумная стоимость вычисления.** Каждая проверка выполняется, пока запрос ждёт, поэтому сервер принимает bcrypt со
  стоимостью от 4 до 16, PBKDF2 от 10 000 до 10 000 000 итераций и argon2 до 256 MiB, 16 проходов и 16 потоков. При запуске он
  предупреждает о хеше слабее bcrypt со стоимостью 10, PBKDF2-SHA256 с 600 000 итераций или argon2id с 19 MiB и 2 проходами;
  один `htpasswd -B` использует стоимость 5, отсюда `-C 12`.
- **Отказ запускаться.** При включённой аутентификации Basic сервер не запускается, если не задан ни один пользователь или
  если запись имеет неверный вид либо стоимость вне допустимого диапазона.
- **Медленный подбор.** После 5 неверных паролей с одного адреса этот адрес ждёт перед следующей попыткой: 1 секунду, с
  удвоением до 60. Пользователя, который уже вошёл, это не задерживает, но клиенты за одним общим адресом (шлюз NAT,
  балансировщик нагрузки) делят ожидание для новых входов.
- **Ничего в журналах.** Конечная точка конфигурации никогда не возвращает пользователей, а запросы к control plane
  записываются (в `retrieve`, дашборде и журнале) с замаскированными учётными данными. На уровне `TRACE` сервер также
  печатает в консоль необработанный сетевой трафик, заголовки включительно: не запускайте `TRACE` там, где этот вывод
  доступен другим.

Если пользователей больше нескольких, держите их в файле в формате, который пишет `htpasswd -B`, по одной записи
`name:hash[:groups]` в строке, `#` для комментариев, и укажите его в `controlPlaneBasicAuthenticationUsersFile`.
Пользователи из файла и из `controlPlaneBasicAuthenticationCredentials` объединяются. Сделайте файл читаемым только для
пользователя, от имени которого работает сервер.

## Назначить каждому вызывающему роль

При `controlPlaneAuthorizationEnabled` каждой операции control plane нужна **роль**, а `controlPlaneScopeMapping` назначает
роли группам пользователей Basic либо областям (scopes) и группам, которые несёт токен [OIDC](#принимать-токены-вашего-провайдера-идентификации).
Сервер этой страницы сопоставляет `qa-team=mutate` и `viewers=read`. `viewer` может перечислить ожидания:

```bash
curl -sk -u 'viewer:look-only' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

но не удалить их:

```bash status=403
curl -sk -u 'viewer:look-only' -X PUT https://localhost:1080/mockserver/clear -d '{ "path": "/inventory/42" }'
```

```text
Forbidden for control plane
```

Роли вложенные: каждая разрешает всё, что разрешает предыдущая.

| Роль | Разрешает |
| --- | --- |
| `read` | Каждый `GET` и `PUT`, которые только читают: `retrieve` (кроме случаев с `extractBodiesLargerThan` или `forwardUnmatchedTo`, которые меняют состояние), `verify`, `verifySequence`, `verifySLO`, `diff`, `explain`, `explainUnmatched`, `debugMismatch`, `lint`, `files/retrieve`, `files/list`, дашборд. |
| `mutate` | Всё остальное: `expectation`, `clear`, `reset`, `configuration`, `chaosExperiment`, `template/test`, конечные точки LLM. |
| `admin` | Сегодня то же, что `mutate`; зарезервирована для будущих административных операций. |

- **По умолчанию закрыто.** Вызывающий, чьи группы не сопоставлены ни одной роли, не может ничего; пустая или неизвестная
  роль ничего не даёт.
- **Несколько групп:** побеждает высшая из ролей. Пользователь одновременно в `viewers` и `qa-team` получает `mutate`.
- **Причина остаётся на сервере.** Отклонённый вызывающий получает `403` и `Forbidden for control plane`; журнал говорит,
  какая роль у него была и какая требовалась. При включённом журнале аудита отказы записываются с `outcome=FORBIDDEN`,
  остальное с `outcome=AUTHORIZED`.
- **Нужен известный вызывающий.** Роли берутся от пользователей Basic и токенов OIDC; если не настроено ни то ни другое,
  авторизовать нечего.

## Принимать токены вашего провайдера идентификации

Если ваша организация уже выдаёт токены доступа OpenID Connect, сервер может принимать их вместо паролей. Укажите издателя
(issuer) и аудиторию (audience), которые несут токены для этого сервера; ключи подписи провайдера сервер находит через его
документ обнаружения, `{issuer}/.well-known/openid-configuration`, если только вы не укажете их адрес в
`controlPlaneOidcJwksUri` (URL или файл):

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER=https://login.example.com \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE=mock-server \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES=mocks \
  quay.io/oxidestack/mock-server:9.4.0
```

Затем вызывающий отправляет `Authorization: Bearer <token>`. Сервер проверяет подпись токена, издателя, аудиторию, срок
действия и области, а его субъекта (`sub`) записывает как вызывающего в журнал аудита. Он требует от настройки следующего, и
пока что-то из этого нарушено, отвечает `401` на каждый запрос к control plane:

- Задан хотя бы издатель или аудитория; иначе подошёл бы любой токен, подписанный этими ключами, кому бы он ни был выдан.
- Издатель и адрес ключей используют `https://`; обычный `http://` принимается только для `localhost` и адресов обратной
  петли.
- Токены содержат срок действия (`exp`) и подписаны асимметричным алгоритмом (RS\*, PS\*, ES\*, EdDSA); токены HMAC и без
  подписи отклоняются.

Отклонённый вызывающий получает только `Unauthorized for control plane`; ожидаемые издатель, аудитория или области пишутся в
журнал сервера, а не отправляются вызывающему. Области читаются из утверждения `scope` как строка, разделённая пробелами;
задайте `controlPlaneOidcScopeClaim`, чтобы читать другое утверждение, например массив в `scp`, `roles` или `groups`. Эти
значения `controlPlaneScopeMapping` также сопоставляет ролям.

Клиенты отправляют токен так: `withControlPlaneJWT(token)` в Java (или `Supplier<String>`, который опрашивается заново для
каждого запроса, чтобы токен можно было обновлять), `bearerToken` или `bearerTokenSupplier` в параметрах клиента Node и
`control_plane_bearer_token` или `control_plane_bearer_token_supplier` в Python.

## Принимать JWT, подписанные вашими ключами

Без провайдера идентификации подписывайте токены сами и передайте серверу открытые ключи в виде набора JSON Web Key Set,
файлом или URL:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneJWTAuthenticationRequired=true \
  -Dmockserver.controlPlaneJWTAuthenticationJWKSource=/etc/mock-server/jwks.json \
  -Dmockserver.controlPlaneJWTAuthenticationExpectedAudience=mock-server \
  -Dmockserver.controlPlaneJWTAuthenticationRequiredClaims=scope \
  -Dmockserver.controlPlaneJWTAuthenticationMatchingClaims=sub=ci
```

Запросу нужен `Authorization: Bearer <token>` с токеном, подписанным одним из этих ключей. При приведённых настройках токен
также должен предназначаться для `mock-server`, нести утверждение `scope`, а `sub` должен равняться `ci`. Отклонённый запрос
получает `401` с причиной:

```text
Unauthorized for control plane - JWT audience rejected: [billing]
Unauthorized for control plane - Expired JWT
Unauthorized for control plane - JWT missing required claims: [scope]
Unauthorized for control plane - JWT sub claim has value bob, must be ci
```

Аудитория проверяется, только когда задан `controlPlaneJWTAuthenticationExpectedAudience`. Клиенты отправляют токен так же,
как для OIDC выше. Чтобы выдавать тестовые токены от имитируемого провайдера идентификации, см. [OAuth2](oauth2.md).

## Требовать клиентский сертификат

При взаимном TLS на control plane вызывающий доказывает, кто он, клиентским сертификатом, подписанным выбранным вами CA.
Передайте серверу сертификат этого CA или цепочку таких сертификатов в файле PEM:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneTLSMutualAuthenticationRequired=true \
  -Dmockserver.controlPlaneTLSMutualAuthenticationCAChain=/etc/mock-server/team-ca.pem
```

```sh nocheck
curl -sk --cert ci-runner.pem --key ci-runner.key -X PUT https://localhost:1080/mockserver/reset
```

Запрос без сертификата или по обычному HTTP получает `401` с `no client certificates found`; запрос с сертификатом, которого
CA не подписывал, получает `no client certificates can be validated by control plane CA`. Как создать CA и клиентский
сертификат, показывает страница [HTTPS и TLS](tls.md). Сервер проверяет только тот сертификат, ключом которого пользовался
клиент:

- он подписан CA из цепочки, напрямую или через промежуточные сертификаты CA, которые клиент отправляет после него; другие
  сертификаты, которые клиент отправляет, лишь помогают найти этот путь и сами по себе никогда не считаются доверенными;
- он и каждый промежуточный действительны по сроку;
- он не является сертификатом CA, не самоподписан (даже если вы поместили его в цепочку) и не входит в сертификаты цепочки;
- если он перечисляет назначения ключа, среди них есть цифровая подпись; если перечисляет расширенные назначения ключа,
  среди них есть аутентификация клиента.

Без цепочки сервер доверяет клиентским сертификатам, подписанным его собственным CA (`certificateAuthorityCertificate` или
созданным через `dynamicallyCreateCertificateAuthorityCertificate`). Поставляемому с ним CA он для этого никогда не
доверяет, потому что закрытый ключ этого CA опубликован и подписать им мог бы кто угодно: сервер не запускается с
включённым mTLS control plane, без цепочки и со встроенным CA в роли собственного, как и со встроенным CA в цепочке. В обоих
случаях он печатает справку по использованию и завершается. `PUT /mockserver/configuration`, который привёл бы к этому,
изменив CA сервера, получает ответ `400` с указанием, что задать вместо этого.

Клиент Java предъявляет сертификат через свой `ClientConfiguration`: задайте `controlPlaneTLSMutualAuthenticationRequired`,
`controlPlanePrivateKeyPath`, `controlPlaneX509CertificatePath` (клиентский сертификат, промежуточные после него) и
`controlPlaneTLSMutualAuthenticationCAChain` (CA, которым он доверяет для собственного сертификата сервера) и передайте его в
`new MockServerClient(configuration, host, port)`. Клиент Node принимает в параметрах `clientCertPemFilePath` и
`clientKeyPemFilePath`; клиент Python — `client_cert_path` и `client_key_path`.

## Аутентификация control plane

Как сочетаются описанные выше методы и что они охватывают:

- **mTLS, JWT и OIDC складываются.** Каждый включённый должен пройти; mTLS проверяется первым.
- **Basic — альтернатива.** Если Basic включён рядом с любым из них, запрос проходит с действительными учётными данными
  Basic или пройдя все остальные включённые методы. Скрипты могут использовать пароль, пока сервисы сохраняют свои токены.
- **Фиксируется при запуске.** Каждый параметр на этой странице, который решает, кто может обращаться и что ему разрешено
  (параметры mTLS, JWT, OIDC и Basic, `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`), читается при запуске
  сервера. `PUT /mockserver/configuration`, меняющий один из них, получает ответ, но значение игнорируется, и журнал об этом
  сообщает, поэтому тот, кто может достучаться до конечной точки конфигурации, не может отключить аутентификацию или дать
  себе роль:

  ```bash
  curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/configuration -d '{
    "controlPlaneBasicAuthenticationRequired": false
  }'
  ```

  ```bash status=401
  curl -sk -X PUT https://localhost:1080/mockserver/reset
  ```

- **Что охватывается.** Каждый путь под `/mockserver/`: ожидания, clear, reset, verify, retrieve, `bind`, `stop`, дашборд и
  его живой WebSocket, конечная точка метрик и конечная точка MCP (`/mockserver/mcp`).
- **Что остаётся открытым.** `/mockserver/status` и `/mockserver/ready` отвечают без учётных данных, поэтому проверкам
  работоспособности они не нужны:

  ```bash
  curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status
  ```

- **Сеансы MCP** аутентифицируются, но роли для каждого инструмента не проверяются: считайте любого аутентифицированного
  вызывающего MCP способным изменять сервер.
- **Дашборд в браузере** не может прикрепить токен-носитель к своему WebSocket: за JWT или OIDC отдавайте его через
  аутентифицирующий обратный прокси или используйте Basic либо взаимный TLS.

## Защитить имитируемые пути и прокси

Проверки выше защищают control plane. Два отдельных параметра защищают остальное:

- **Имитируемые пути.** `dataPlaneAuthenticationRequired` и свойства `dataPlane*` заставляют каждый запрос data plane нести
  учётные данные HTTP Basic, токен-носитель или ключ API, как бы ни был запущен сервер. Имитация DNS не охватывается.
  Свойства перечисляет страница [Конфигурация](configuration.md).
- **Прокси.** Если заданы `proxyAuthenticationUsername`, `proxyAuthenticationPassword` и, по желанию,
  `proxyAuthenticationRealm`, сервер отвечает на `CONNECT` или проксируемый запрос без действительных учётных данных
  `Proxy-Authorization` статусом `407 Proxy Authentication Required` и
  `Proxy-Authenticate: Basic realm="…"`. Имя схемы `Basic` может быть в любом ASCII-регистре, перед токеном допустимы
  один или несколько пробелов; сам токен сравнивается точно. Запрос к другому хосту в абсолютной форме
  (`GET http://other/…`) отклоняется до сопоставления с любыми ожиданиями. Заголовок `Proxy-Authorization` удаляется
  после проверки, поэтому он не попадает ни в журнал, ни в `retrieve`, ни в записи, ни в проксируемое рукопожатие
  WebSocket.

`withProxyConfiguration()` клиента Java — это другое: он задаёт, как клиент достигает сервера через прокси вашей сети, и не
добавляет серверу аутентификации ([Клиенты](clients.md)).

## Укрепить общий сервер

Аутентификация — один из слоёв. Для сервера, доступного другим:

- держите порт вне сетей, которым он не нужен, или привязывайте к loopback;
- запускайте сервер прямо перед тестами и останавливайте после них;
- ограничьте доступ браузеров к control plane теми источниками, которым он нужен ([CORS](cors.md));
- требуйте клиентские сертификаты на каждом соединении, включая data plane ([HTTPS и TLS](tls.md));
- задайте значения ниже.

При запуске сервер предупреждает о каждом из `localBoundIP`, `attemptToProxyIfNoMatchingExpectation`,
`forwardProxyBlockPrivateNetworks` и ограничений разбора запросов, который не задан, называя значение, которое будет по
умолчанию в будущем мажорном выпуске. Каждый задаётся переменной окружения, параметром `-Dmockserver.<name>=` или строкой
файла свойств ([Конфигурация](configuration.md)).

| Параметр | Значение | Эффект |
| --- | --- | --- |
| `localBoundIP` | `127.0.0.1` | Слушает только loopback. В контейнере оставьте `0.0.0.0` и ограничивайте доступ на уровне контейнера, сети или оркестратора. |
| `attemptToProxyIfNoMatchingExpectation` | `false` | Запрос, которому не соответствует ни одно ожидание, получает `404` вместо перенаправления на названный в нём хост. |
| `forwardProxyBlockPrivateNetworks` | `true` | Перенаправление и проксирование отказывают целям, которые разрешаются в loopback, link-local, частные (RFC 1918), carrier-grade NAT (`100.64.0.0/10`) или адреса метаданных облака вроде `169.254.169.254`. Фиксируется при запуске. |
| `forwardProxyAllowedHosts`, `forwardProxyDeniedHosts` | `api.example.com,*.partner.example`; `10.0.0.0/8` | Перенаправления, проксируемые и воспроизводимые запросы, вебхуки и получение OpenAPI по URL идут только к перечисленным хостам или никогда к запрещённым хостам, доменам и блокам CIDR; запрещающий список главнее. Блок CIDR также сопоставляется с адресом, в который разрешается имя, когда сервер подключается напрямую. Фиксируется при запуске. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `JVM` или `CUSTOM` с `forwardProxyTLSCustomTrustX509Certificates` | Проверяет сертификаты HTTPS вышестоящих серверов по стандартному набору доверенных корней или по вашему набору CA. По умолчанию, `ANY`, доверяет любому сертификату. |
| `tlsAllowInsecureProtocols` | `false` (по умолчанию) | Согласует только TLS 1.2 и 1.3. `tlsProtocols=TLSv1.3` требует 1.3. |
| `maxInitialLineLength` | `8192` | Ограничивает строку запроса. По умолчанию — 64 KiB. |
| `maxHeaderSize` | `16384` | Ограничивает заголовки запроса по HTTP/1.1, HTTP/2 и HTTP/3 (где URL считается заголовком) и заголовки ответа, читаемые от вышестоящего сервера. По умолчанию — 256 KiB. |
| `maxChunkSize` | `16384` | Ограничивает один чанк тела с chunked-кодированием. |
| `maxRequestBodySize`, `maxResponseBodySize` | ваши самые большие нагрузки | Ограничивают тела. |
| `metricsEnabled` | `false` (по умолчанию) | Конечной точки метрик нет вообще. |
| `velocityDisallowClassLoading` | `true` (по умолчанию) | Шаблоны Velocity не могут загружать классы. |

`JVM` доверяет корням стандартного хранилища доверия Java, проверяемым собственной библиотекой TLS этого сервера
([расхождения](../../../divergences.md)). Шаблоны ответов пишутся на Velocity или Mustache; шаблон JavaScript не
выполняется, поэтому параметры `javascript*` не действуют ([Шаблоны ответов](response-templates.md)).

### Защита конечной точки сбора метрик

`/mockserver/metrics` выключена, пока не включён `metricsEnabled`; тогда она входит в control plane, и когда включена
аутентификация, сборщику нужны учётные данные, как любому другому вызывающему. При выключенной аутентификации любой, кто
может достучаться до порта, может прочитать её метки: хосты, на которые сервер перенаправляет (`upstream_host`, только хост,
не более 500 различных значений, остальное как `_other`), а при [имитации ответов LLM](llm-response-mocking.md) —
провайдера и модель в сериях токенов и стоимости. Чтобы держать её закрытой, оставьте её выключенной, пускайте только свой
сборщик на сетевом уровне (правило межсетевого экрана, `NetworkPolicy` Kubernetes) или отправляйте метрики сами через
OpenTelemetry (`otelMetricsEnabled`) или удалённую запись Prometheus (`prometheusRemoteWriteEnabled`), которым конечная
точка не нужна ([Наблюдаемость](observability.md)).

```bash status=404
curl -sk -o /dev/null -u 'ci:tea-for-two' https://localhost:1080/mockserver/metrics
```

## Справочник

Каждый параметр читается только при запуске. Переменная окружения — это имя свойства в верхнем регистре с `_` между словами
и префиксом `MOCKSERVER_`, кроме случаев, когда таблица называет её иначе.

| Свойство | По умолчанию | Значение |
| --- | --- | --- |
| `controlPlaneBasicAuthenticationRequired` | `false` | Принимать учётные данные Basic на control plane. |
| `controlPlaneBasicAuthenticationCredentials` | пусто | Пользователи, `name:hash[:groups]`, разделённые `;` или переводами строк. Никогда не возвращаются конечной точкой конфигурации. |
| `controlPlaneBasicAuthenticationUsersFile` | пусто | Файл пользователей в том же формате, объединяется с вышеуказанным. |
| `controlPlaneBasicAuthenticationAllowInsecure` | `false` | Принимать учётные данные Basic по обычному HTTP. Только для тестов в частной сети; сервер предупреждает при запуске. За прокси, завершающим TLS, пусть он подключается к серверу по HTTPS. |
| `controlPlaneAuthorizationEnabled` | `false` | Требовать роль для каждой операции control plane. |
| `controlPlaneScopeMapping` | пусто | Пары `group=role` через запятую: `platform-admins=admin,qa-team=mutate,viewers=read`. |
| `controlPlaneOidcAuthenticationRequired` | `false` | Требовать токен доступа OIDC. |
| `controlPlaneOidcIssuer` | пусто | Требуемый `iss`; также место, где обнаруживаются ключи. |
| `controlPlaneOidcJwksUri` | пусто | Ключи провайдера, URL или файл; при пустом значении обнаруживаются по издателю. |
| `controlPlaneOidcAudience` | пусто | Требуемый `aud`. |
| `controlPlaneOidcRequiredScopes` | пусто | Области, которые токен должен нести все, через запятую. |
| `controlPlaneOidcScopeClaim` | `scope` | Утверждение с областями: строка, разделённая пробелами, или массив. |
| `controlPlaneJWTAuthenticationRequired` | `false` | Требовать JWT, подписанный ключом из источника JWK. |
| `controlPlaneJWTAuthenticationJWKSource` | пусто | Набор JSON Web Key Set, файл или URL. |
| `controlPlaneJWTAuthenticationExpectedAudience` | пусто | Требуемый `aud`; при пустом значении не проверяется. |
| `controlPlaneJWTAuthenticationRequiredClaims` | пусто | Утверждения, которые должны присутствовать, через запятую: `scope,sub`. |
| `controlPlaneJWTAuthenticationMatchingClaims` | пусто | Утверждения, которые должны иметь значение, `name=value` через запятую: `sub=ci,scope=internal`. |
| `controlPlaneTLSMutualAuthenticationRequired` | `false` | Требовать клиентский сертификат в запросах к control plane. |
| `controlPlaneTLSMutualAuthenticationCAChain` | пусто | CA, подписывающие клиентские сертификаты, PEM. Переменная окружения `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`. |
| `controlPlanePrivateKeyPath` | пусто | Для клиента Java: ключ, который он предъявляет. Переменная окружения `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`. |
| `controlPlaneX509CertificatePath` | пусто | Для клиента Java: сертификат, который он предъявляет, промежуточные после него. Переменная окружения `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`. |

В JVM, где работает клиент Java, `controlPlaneTLSMutualAuthenticationCAChain` — также единственный набор CA, которым клиент
доверяет для сертификата сервера, поэтому он должен включать CA, подписавший этот сертификат. Когда клиент и лаунчер,
запускающий сервер, делят свойство в одной JVM, дайте серверу собственный CA (`certificateAuthorityCertificate`,
`certificateAuthorityPrivateKey`) и поместите его в цепочку.

## Куда дальше

| Чтобы | Читайте |
| --- | --- |
| создать CA и клиентские сертификаты и обслуживать HTTPS | [HTTPS и TLS](tls.md) |
| выбрать, какие веб-страницы могут обращаться к control plane | [CORS](cors.md) |
| имитировать провайдера идентификации, выдающего ваши токены | [OAuth2](oauth2.md) |
| записывать в журнал аудита, кто обращался к control plane | [Конфигурация](configuration.md) |
