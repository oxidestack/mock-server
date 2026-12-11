# Мок поставщика удостоверений SAML

<!-- languages:begin -->
[English](../../../guide/saml.md) · **Русский** · [中文](../../zh/guide/saml.md) · [Español](../../es/guide/saml.md)
<!-- languages:end -->
<!-- translation of docs/guide/saml.md: c3c1355d97a6 -->

Приложение, которое входит через SAML 2.0, — это **поставщик услуг** (service provider): он отправляет браузер
пользователя к **поставщику удостоверений** (identity provider) и принимает подписанное утверждение (assertion), с
которым браузер возвращается. Один запрос, `PUT /mockserver/saml`, превращает mock-server в такого поставщика
удостоверений. Он публикует метаданные со своим сертификатом подписи, отвечает на единый вход утверждением, которое
подписывает для названного вами пользователя, и отвечает на единый выход. Ваш поставщик услуг проверяет подпись по
метаданным так же, как проверял бы подпись настоящего поставщика.

Это нужно, чтобы проверить вход и выход SAML-приложения без настоящего поставщика удостоверений, а также убедиться, что
приложение отвергает утверждение с истёкшим сроком, предназначенное другому поставщику услуг или с испорченной
подписью.

```mermaid
sequenceDiagram
    accTitle: Единый вход через мок поставщика удостоверений
    accDescr: Браузер несёт AuthnRequest в mock-server и подписанный Response обратно поставщику услуг.
    participant B as Браузер
    participant S as Ваш поставщик услуг
    participant M as mock-server
    S->>M: GET /saml/metadata (при старте)
    M-->>S: entity ID, сертификат, конечные точки
    B->>S: GET /pages/42
    S-->>B: форма, которая отправляет AuthnRequest
    B->>M: POST /saml/sso (SAMLRequest, RelayState)
    M-->>B: форма, которая отправляет подписанный Response
    B->>S: POST /saml/acs (SAMLResponse, RelayState)
    S-->>B: вход выполнен, возврат на /pages/42
```

В примерах на этой странице пользователь Ada входит в корпоративную вики — поставщик услуг на
`https://wiki.example.com`.

## Создайте поставщика удостоверений

Отправьте конфигурацию поставщика. Все поля необязательны: пустое тело даёт работающего поставщика со значениями по
умолчанию из таблицы [Конфигурация](#конфигурация), а его поставщик услуг — приложение на `http://localhost:8080`.
Здесь заданы конечные точки вики, пользователь и два атрибута:

<!-- tabs -->

**Java**

```java
import java.util.Map;

import org.mockserver.client.MockServerClient;
import org.mockserver.saml.SamlProviderConfiguration;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.mockSamlProvider(
    new SamlProviderConfiguration()
        .setSpEntityId("https://wiki.example.com/saml/metadata")
        .setAssertionConsumerServiceUrl("https://wiki.example.com/saml/acs")
        .setSpSingleLogoutServiceUrl("https://wiki.example.com/saml/slo")
        .setSubjectNameId("ada@example.com")
        .setAttributes(Map.of("displayName", "Ada Lovelace", "groups", "editors"))
);
```

**JavaScript**

```javascript
// в mockserver-client нет вызова для поставщика: отправьте конфигурацию по HTTP
await fetch('http://localhost:1080/mockserver/saml', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    spEntityId: 'https://wiki.example.com/saml/metadata',
    assertionConsumerServiceUrl: 'https://wiki.example.com/saml/acs',
    spSingleLogoutServiceUrl: 'https://wiki.example.com/saml/slo',
    subjectNameId: 'ada@example.com',
    attributes: { displayName: 'Ada Lovelace', groups: 'editors' },
  }),
});
```

**Python**

```python
import requests

# в клиенте Python нет вызова для поставщика: отправьте конфигурацию по HTTP
requests.put(
    "http://localhost:1080/mockserver/saml",
    json={
        "spEntityId": "https://wiki.example.com/saml/metadata",
        "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
        "spSingleLogoutServiceUrl": "https://wiki.example.com/saml/slo",
        "subjectNameId": "ada@example.com",
        "attributes": {"displayName": "Ada Lovelace", "groups": "editors"},
    },
).raise_for_status()
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/saml -d '{
  "spEntityId": "https://wiki.example.com/saml/metadata",
  "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
  "spSingleLogoutServiceUrl": "https://wiki.example.com/saml/slo",
  "subjectNameId": "ada@example.com",
  "attributes": { "displayName": "Ada Lovelace", "groups": "editors" }
}'
```

<!-- /tabs -->

Сервер отвечает `201 Created` и перечисляет добавленные ожидания; клиент Java возвращает их как `Expectation[]`:

| `id` ожидания | Запрос | Что отвечает |
| --- | --- | --- |
| `saml.metadata` | `GET /saml/metadata` | метаданные поставщика удостоверений |
| `saml.sso` | `/saml/sso`, любой метод | единый вход: форма, которая отправляет поставщику услуг подписанный `Response` |
| `saml.slo` | `/saml/logout`, любой метод | единый выход: форма, которая отправляет подписанный `LogoutResponse` |

## Направьте на него свой поставщик услуг

Дайте поставщику услуг URL метаданных. В метаданных указаны entity ID поставщика удостоверений, его сертификат подписи,
формат name ID и конечные точки единого входа и выхода, обе с привязкой HTTP-POST:

```bash
curl -s http://localhost:1080/saml/metadata
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="http://localhost:1080/saml/idp">
  <md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo>
        <ds:X509Data>
          <ds:X509Certificate>MIIDSjCCAjKgAwIBAgIIA/TxV1BtVecwDQYJ...</ds:X509Certificate>
        </ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="http://localhost:1080/saml/logout"/>
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="http://localhost:1080/saml/sso"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>
```

Адреса конечных точек строятся из entity ID, `idpEntityId`; по умолчанию это `http://localhost:1080/saml/idp`. Если
сервер доступен не на `localhost:1080` (например, в контейнере на порту, который выбрал Docker), задайте в
`idpEntityId` адрес, по которому до него добирается ваш поставщик услуг (`http://localhost:32768/saml/idp`), иначе
браузер уйдёт не туда.

В Spring Boot регистрации relying party достаточно метаданных:

```yaml
spring:
  security:
    saml2:
      relyingparty:
        registration:
          wiki:
            entity-id: https://wiki.example.com/saml/metadata
            assertingparty:
              metadata-uri: http://localhost:1080/saml/metadata
```

## Выполните вход пользователя

Браузер приносит `AuthnRequest` поставщика услуг на `/saml/sso` в параметре `SAMLRequest` — в строке запроса или в
теле формы — вместе с `RelayState`, который выбрал поставщик услуг. Страницы входа нет: сервер сразу отвечает
HTML-страницей, форма которой отправляет подписанный `Response` на assertion consumer service и сама отправляется.

Этот блок играет роль браузера: он отправляет минимальный `AuthnRequest`, достаёт `SAMLResponse` из формы и
декодирует его:

```bash
AUTHN_REQUEST=$(printf '%s' '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"
  ID="_req-7f3a" Version="2.0" IssueInstant="2026-12-01T10:00:00Z"/>' | base64 | tr -d '\n')

curl -s -X POST http://localhost:1080/saml/sso \
  --data-urlencode "SAMLRequest=$AUTHN_REQUEST" --data-urlencode "RelayState=/pages/42" \
  | sed -n 's/.*name="SAMLResponse" value="\([^"]*\)".*/\1/p' \
  | base64 -d | sed 's/></>\n</g'
```

```text
<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" Destination="https://wiki.example.com/saml/acs" ID="_9e19d623-86c1-4daa-ae26-a3be56d59ad7" InResponseTo="_req-7f3a" IssueInstant="2026-12-01T22:01:36Z" Version="2.0">
<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">http://localhost:1080/saml/idp</saml:Issuer>
<samlp:Status>
<samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/>
</samlp:Status>
<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_6bebf6f2-44d4-4c57-b158-4580f000a0b6" IssueInstant="2026-12-01T22:01:36Z" Version="2.0">
<saml:Issuer>http://localhost:1080/saml/idp</saml:Issuer>
<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
  ... SignedInfo over #_6bebf6f2-..., rsa-sha256, SignatureValue, X509Certificate ...
</ds:Signature>
<saml:Subject>
<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">ada@example.com</saml:NameID>
<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">
<saml:SubjectConfirmationData InResponseTo="_req-7f3a" NotOnOrAfter="2026-12-01T23:01:36Z" Recipient="https://wiki.example.com/saml/acs"/>
</saml:SubjectConfirmation>
</saml:Subject>
<saml:Conditions NotBefore="2026-12-01T22:01:36Z" NotOnOrAfter="2026-12-01T23:01:36Z">
<saml:AudienceRestriction>
<saml:Audience>https://wiki.example.com/saml/metadata</saml:Audience>
</saml:AudienceRestriction>
</saml:Conditions>
<saml:AuthnStatement AuthnInstant="2026-12-01T22:01:36Z" SessionIndex="_e258b2eb-25de-4374-b1f5-b07084d24848" SessionNotOnOrAfter="2026-12-01T23:01:36Z">
<saml:AuthnContext>
<saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef>
</saml:AuthnContext>
</saml:AuthnStatement>
<saml:AttributeStatement>
<saml:Attribute Name="displayName" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">
<saml:AttributeValue>Ada Lovelace</saml:AttributeValue>
</saml:Attribute>
<saml:Attribute Name="groups" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">
<saml:AttributeValue>editors</saml:AttributeValue>
</saml:Attribute>
</saml:AttributeStatement>
</saml:Assertion>
</samlp:Response>
```

Всё, что проверяет поставщик услуг, здесь есть:

- **Подпись** охватывает утверждение; это вложенная (enveloped) XML-подпись с исключительной канонизацией, и она несёт
  сертификат, который публикуют метаданные. Сам `Response` вокруг неё не подписан.
- **`InResponseTo`** в `Response` и в подтверждении субъекта — это `ID` из `AuthnRequest`. Запрос может быть простым
  base64 (привязка HTTP-POST) или сжатым deflate и затем base64 (привязка HTTP-Redirect). Без `SAMLRequest` или с таким,
  у которого `ID` не прочитать, в ответе нет `InResponseTo`, как у непрошеного.
- **Аудитория** — это `spEntityId`, а **получатель** и `Destination` — `assertionConsumerServiceUrl`. Собственный
  URL assertion consumer в `AuthnRequest`, если он указан, не используется.
- **Окно действия** открывается в момент выпуска и закрывается через `sessionDurationSeconds`: в условиях, в
  подтверждении субъекта и в сеансе.

Форма также несёт полученный `RelayState`, чтобы поставщик услуг мог вернуть пользователя на запрошенную им страницу.
Каждый запрос получает новый ответ с новыми ID.

## Выполните выход пользователя

Единый выход работает так же: браузер приносит `LogoutRequest` поставщика услуг на `/saml/logout`, а в ответ приходит
форма, которая отправляет `LogoutResponse` на `spSingleLogoutServiceUrl` вместе с `RelayState`. `LogoutResponse`
подписан целиком, со статусом `Success` и `InResponseTo`, равным `ID` запроса:

```bash
LOGOUT_REQUEST=$(printf '%s' '<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"
  ID="_logout-1" Version="2.0"/>' | base64 | tr -d '\n')

curl -s -X POST http://localhost:1080/saml/logout \
  --data-urlencode "SAMLRequest=$LOGOUT_REQUEST" --data-urlencode "RelayState=/" \
  | grep -E 'action=|RelayState'
```

```text
<form method="post" action="https://wiki.example.com/saml/slo">
<input type="hidden" name="RelayState" value="/"/>
```

Чтобы обойтись без единого выхода, задайте `sloServiceUrl` равным `null`: тогда в метаданных нет службы выхода, а
поставщик не добавляет ожидание `saml.slo`.

## Проверьте сценарии отказа

Три настройки заставляют поставщика выпускать ответы, которые ваш поставщик услуг обязан отвергнуть, — так можно
проверить, что он их отвергает. Каждая действует на все ответы, которые выпускает поставщик:

| Настройка | Что в утверждении неверно |
| --- | --- |
| `expiredAssertion` | `NotOnOrAfter` в условиях, в подтверждении субъекта и в сеансе приходится на час раньше момента выпуска |
| `wrongAudience` | аудитория — это `spEntityId` с добавленным `/wrong-audience` |
| `tamperedSignature` | в значении подписи утверждения изменён первый символ, и она не проходит проверку |

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/saml -d '{
  "spEntityId": "https://wiki.example.com/saml/metadata",
  "assertionConsumerServiceUrl": "https://wiki.example.com/saml/acs",
  "subjectNameId": "ada@example.com",
  "wrongAudience": true
}'

curl -s http://localhost:1080/saml/sso \
  | sed -n 's/.*name="SAMLResponse" value="\([^"]*\)".*/\1/p' \
  | base64 -d | sed 's/></>\n</g' | grep '<saml:Audience>'
```

```text
<saml:Audience>https://wiki.example.com/saml/metadata/wrong-audience</saml:Audience>
```

Ваш поставщик услуг должен ответить ошибкой на отправку каждого из таких ответов и оставить пользователя без входа.

## Как работает поставщик

### Один поставщик за раз

Каждый `PUT /mockserver/saml` добавляет свои ожидания под теми же фиксированными id, так что второй вызов заменяет
первого поставщика. [Сброс](clearing-and-resetting.md) удаляет поставщика и его ожидания. Поставщик, созданный без
единого выхода, оставляет на месте ожидание `saml.slo` предыдущего, и оно отвечает `404`: сбросьте состояние перед
переключением или удалите ожидание по его id.

### Учётные данные подписи

Если они не заданы, сервер при каждом вызове генерирует пару ключей для `signingAlgorithm` и самоподписанный
сертификат к ней, действительный с момента сутки назад в течение десяти лет. Поставщик услуг, сохранивший метаданные
предыдущего поставщика, тогда держит сертификат, который уже не проходит проверку: пусть он прочитает метаданные
заново, либо задайте учётные данные сами, чтобы они не менялись между вызовами и перезапусками:

- `signingPrivateKeyPem`: закрытый ключ, PEM;
- `signingCertificatePem`: его сертификат, PEM; его несут метаданные и каждая подпись.

Нужны оба; один без другого игнорируется, и учётные данные генерируются. PEM, который не удаётся прочитать, обрывает
вызов с `500`. Алгоритм должен подходить ключу: `RS256`, `RS384` или `RS512` для ключа RSA; `ES256`, `ES384` или
`ES512` для ключа EC. Любой другой алгоритм принимается как `RS256`.

## Конфигурация

Тело `PUT /mockserver/saml`; все поля необязательны. Схема есть в [справочнике API](api.md).

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `idpEntityId` | `http://localhost:1080/saml/idp` | entity ID поставщика удостоверений, `Issuer` каждого сообщения; относительные пути конечных точек разрешаются по его схеме, хосту и порту |
| `metadataUrl` | `/saml/metadata` | путь конечной точки метаданных |
| `ssoServiceUrl` | `/saml/sso` | путь конечной точки единого входа |
| `sloServiceUrl` | `/saml/logout` | путь конечной точки единого выхода; `null` убирает единый выход |
| `spEntityId` | `http://localhost:8080/saml/sp` | entity ID поставщика услуг: аудитория утверждения |
| `assertionConsumerServiceUrl` | `http://localhost:8080/saml/acs` | куда отправляется `Response`: его `Destination` и получатель |
| `spSingleLogoutServiceUrl` | `http://localhost:8080/saml/slo` | куда отправляется `LogoutResponse` |
| `subjectNameId` | `mock-user@example.com` | пользователь: `NameID` субъекта |
| `nameIdFormat` | `urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress` | `Format` у `NameID`, он же в метаданных |
| `attributes` | нет | атрибуты утверждения: имя и одно значение у каждого |
| `sessionDurationSeconds` | `3600` | сколько действуют утверждение и сеанс |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` или `ES512` |
| `signingPrivateKeyPem`, `signingCertificatePem` | сгенерированные | учётные данные подписи ([Учётные данные подписи](#учётные-данные-подписи)) |
| `expiredAssertion` | `false` | выпускать утверждения с истёкшим сроком |
| `wrongAudience` | `false` | выпускать утверждения для другой аудитории |
| `tamperedSignature` | `false` | выпускать утверждения, у которых подпись не проходит проверку |

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| вместо этого сделать мок поставщика OpenID Connect | [Мок поставщика OpenID Connect](oidc-provider.md) |
| сделать мок API управления учётными записями, в который их отправляет поставщик удостоверений | [SCIM](../../../guide/scim.md) |
| создать поставщика из дашборда | [Дашборд](dashboard.md) |
| запускать сервер на каждый прогон тестов на порту, который выбирает Docker | [Testcontainers](../../../guide/testcontainers.md) |
