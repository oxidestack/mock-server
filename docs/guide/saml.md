# Mock a SAML identity provider

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/saml.md) · [中文](../i18n/zh/guide/saml.md) · [Español](../i18n/es/guide/saml.md)
<!-- languages:end -->

An application that signs users in with SAML 2.0 is a **service provider**: it sends the user's browser to an
**identity provider**, and accepts the signed assertion the browser brings back. One request,
`PUT /mockserver/saml`, makes mock-server that identity provider. It publishes metadata with its signing certificate,
answers single sign-on with an assertion it signs for the user you name, and answers single logout. Your service
provider verifies the signature against the metadata as it would a real provider's.

Use it to test the sign-in and logout of a SAML application without a real identity provider, and to test that it
refuses an assertion that is expired, meant for another service provider, or carries a broken signature.

```mermaid
sequenceDiagram
    accTitle: Single sign-on against the mock identity provider
    accDescr: The browser carries an AuthnRequest to mock-server and a signed Response back to the service provider.
    participant B as Browser
    participant S as Your service provider
    participant M as mock-server
    S->>M: GET /saml/metadata (at start-up)
    M-->>S: entity ID, certificate, endpoints
    B->>S: GET /pages/42
    S-->>B: a form that posts the AuthnRequest
    B->>M: POST /saml/sso (SAMLRequest, RelayState)
    M-->>B: a form that posts the signed Response
    B->>S: POST /saml/acs (SAMLResponse, RelayState)
    S-->>B: signed in, back to /pages/42
```

The examples on this page sign the user Ada in to a team wiki, a service provider at `https://wiki.example.com`.

## Create the identity provider

Send the provider's configuration. Every field is optional: an empty body gives a working provider with the
defaults of the [Configuration](#configuration) table, whose service provider is an application on
`http://localhost:8080`. This one names the wiki's endpoints, the user, and two attributes:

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
// mockserver-client has no call for the provider: send the configuration over HTTP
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

# the Python client has no call for the provider: send the configuration over HTTP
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

The server answers `201 Created` with the expectations it added; the Java client returns them as an
`Expectation[]`:

| Expectation `id` | Request | What it answers |
| --- | --- | --- |
| `saml.metadata` | `GET /saml/metadata` | the identity provider's metadata |
| `saml.sso` | `/saml/sso`, any method | single sign-on: a form that posts a signed `Response` to the service provider |
| `saml.slo` | `/saml/logout`, any method | single logout: a form that posts a signed `LogoutResponse` |

## Point your service provider at it

Give your service provider the metadata URL. The metadata names the identity provider's entity ID, its signing
certificate, the name ID format, and the single sign-on and logout endpoints, both with the HTTP-POST binding:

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

The endpoints' addresses are built from the entity ID, `idpEntityId`, whose default is
`http://localhost:1080/saml/idp`. When the server is not on `localhost:1080`, as in a container on a port Docker
picked, set `idpEntityId` to the address your service provider reaches it on
(`http://localhost:32768/saml/idp`), or the browser is sent to the wrong place.

In Spring Boot, a relying party registration needs only the metadata:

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

## Sign a user in

The browser brings the service provider's `AuthnRequest` to `/saml/sso` as the `SAMLRequest` parameter, in the query
or in a form body, with the `RelayState` the service provider chose. There is no login page: the server answers at
once with an HTML page whose form posts the signed `Response` to the assertion consumer service, and submits itself.

This block plays the browser: it sends a minimal `AuthnRequest`, takes the `SAMLResponse` out of the form, and decodes
it:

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

What the service provider checks is all there:

- **The signature** covers the assertion, an enveloped XML signature with exclusive canonicalisation, and carries the
  certificate the metadata publishes. The `Response` around it is not signed.
- **`InResponseTo`**, on the `Response` and on the subject confirmation, is the `ID` of the `AuthnRequest`. The
  request may be plain base64 (the HTTP-POST binding) or deflated and then base64 (the HTTP-Redirect binding). Without
  a `SAMLRequest`, or with one whose `ID` cannot be read, the response has no `InResponseTo`, as an unsolicited one.
- **The audience** is `spEntityId`, and the **recipient** and `Destination` are `assertionConsumerServiceUrl`. The
  `AuthnRequest`'s own assertion consumer URL, if it names one, is not used.
- **The validity window** opens at the time of issue and closes `sessionDurationSeconds` later, on the conditions,
  the subject confirmation and the session.

The form also carries the `RelayState` it was given, so the service provider can send the user back to the page they
asked for. Every request gets a new response, with new IDs.

## Log a user out

Single logout works the same way: the browser brings the service provider's `LogoutRequest` to `/saml/logout`, and
the answer is a form that posts a `LogoutResponse` to `spSingleLogoutServiceUrl`, with `RelayState`. The whole
`LogoutResponse` is signed, with status `Success` and `InResponseTo` the request's `ID`:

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

To leave single logout out, set `sloServiceUrl` to `null`: the metadata then names no logout service, and the
provider adds no `saml.slo` expectation.

## Test the failure paths

Three settings make the provider issue responses your service provider must refuse, so you can test that it does.
Each applies to every response the provider issues:

| Setting | What the assertion gets wrong |
| --- | --- |
| `expiredAssertion` | `NotOnOrAfter`, on the conditions, the subject confirmation and the session, is an hour before the time of issue |
| `wrongAudience` | the audience is `spEntityId` with `/wrong-audience` appended |
| `tamperedSignature` | the assertion's signature value has its first character changed, so it does not verify |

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

Your service provider should answer the post of each of these responses with an error, and leave the user signed out.

## How the provider works

### One provider at a time

Each `PUT /mockserver/saml` adds its expectations under the same fixed ids, so a second call replaces the first
provider. A [reset](clearing-and-resetting.md) removes the provider and its expectations. A provider created without
single logout leaves an earlier provider's `saml.slo` expectation in place, which then answers `404`: reset before
switching, or clear it by its id.

### The signing credential

Without one supplied, the server generates a key pair for the `signingAlgorithm` and a self-signed certificate for
it, valid from a day before for ten years, on every call. A service provider that stored the metadata of an earlier
provider then holds a certificate that no longer verifies: have it read the metadata again, or supply the credential
so it stays the same across calls and restarts:

- `signingPrivateKeyPem`: the private key, PEM;
- `signingCertificatePem`: its certificate, PEM, which the metadata and every signature carry.

Both are needed; one without the other is ignored and a credential generated. A PEM that cannot be read fails the
call with `500`. The algorithm must suit the key: `RS256`, `RS384` or `RS512` for an RSA key; `ES256`, `ES384` or
`ES512` for an EC key. An algorithm that is none of these is taken as `RS256`.

## Configuration

The body of `PUT /mockserver/saml`; every field is optional. The [API reference](api.md) has the schema.

| Field | Default | Meaning |
| --- | --- | --- |
| `idpEntityId` | `http://localhost:1080/saml/idp` | the identity provider's entity ID, the `Issuer` of every message; relative endpoint paths resolve against its scheme, host and port |
| `metadataUrl` | `/saml/metadata` | the metadata endpoint's path |
| `ssoServiceUrl` | `/saml/sso` | the single sign-on endpoint's path |
| `sloServiceUrl` | `/saml/logout` | the single logout endpoint's path; `null` leaves single logout out |
| `spEntityId` | `http://localhost:8080/saml/sp` | the service provider's entity ID: the assertion's audience |
| `assertionConsumerServiceUrl` | `http://localhost:8080/saml/acs` | where the `Response` is posted: its `Destination` and the recipient |
| `spSingleLogoutServiceUrl` | `http://localhost:8080/saml/slo` | where the `LogoutResponse` is posted |
| `subjectNameId` | `mock-user@example.com` | the user: the subject's `NameID` |
| `nameIdFormat` | `urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress` | the `NameID`'s `Format`, also in the metadata |
| `attributes` | none | attributes of the assertion, a name and one value each |
| `sessionDurationSeconds` | `3600` | how long the assertion and the session are valid |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` or `ES512` |
| `signingPrivateKeyPem`, `signingCertificatePem` | generated | the signing credential ([The signing credential](#the-signing-credential)) |
| `expiredAssertion` | `false` | issue assertions that have expired |
| `wrongAudience` | `false` | issue assertions for another audience |
| `tamperedSignature` | `false` | issue assertions whose signature does not verify |

## Where to go next

| To | Read |
| --- | --- |
| mock an OpenID Connect provider instead | [Mock an OpenID Connect provider](oidc-provider.md) |
| mock the user provisioning API the identity provider pushes to | [SCIM](scim.md) |
| create the provider from the dashboard | [Dashboard](dashboard.md) |
| start a server for each test run, on a port Docker picks | [Testcontainers](testcontainers.md) |
