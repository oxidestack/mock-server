# Simular un proveedor de identidad SAML

<!-- languages:begin -->
[English](../../../guide/saml.md) · [Русский](../../ru/guide/saml.md) · [中文](../../zh/guide/saml.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/saml.md: c3c1355d97a6 -->

Una aplicación que inicia la sesión de sus usuarios con SAML 2.0 es un **proveedor de servicio** (service provider): envía el navegador del usuario a un
**proveedor de identidad** (identity provider) y acepta la aserción firmada que el navegador trae de vuelta. Una sola petición,
`PUT /mockserver/saml`, convierte a mock-server en ese proveedor de identidad. Publica metadatos con su certificado de firma,
responde al inicio de sesión único con una aserción que firma para el usuario que indiques, y responde al cierre de sesión único. Tu proveedor de
servicio verifica la firma contra los metadatos igual que lo haría con un proveedor real.

Úsalo para probar el inicio y el cierre de sesión de una aplicación SAML sin un proveedor de identidad real, y para comprobar que rechaza una
aserción caducada, destinada a otro proveedor de servicio o con la firma alterada.

```mermaid
sequenceDiagram
    accTitle: Inicio de sesión único contra el proveedor de identidad simulado
    accDescr: El navegador lleva un AuthnRequest a mock-server y una Response firmada de vuelta al proveedor de servicio.
    participant B as Navegador
    participant S as Tu proveedor de servicio
    participant M as mock-server
    S->>M: GET /saml/metadata (al arrancar)
    M-->>S: entity ID, certificado, endpoints
    B->>S: GET /pages/42
    S-->>B: un formulario que envía el AuthnRequest
    B->>M: POST /saml/sso (SAMLRequest, RelayState)
    M-->>B: un formulario que envía la Response firmada
    B->>S: POST /saml/acs (SAMLResponse, RelayState)
    S-->>B: sesión iniciada, de vuelta a /pages/42
```

Los ejemplos de esta página inician la sesión del usuario Ada en la wiki de un equipo, un proveedor de servicio en `https://wiki.example.com`.

## Crear el proveedor de identidad

Envía la configuración del proveedor. Todos los campos son opcionales: un cuerpo vacío da un proveedor funcional con los
valores por defecto de la tabla de [Configuración](#configuración), cuyo proveedor de servicio es una aplicación en
`http://localhost:8080`. Este ejemplo indica los endpoints de la wiki, el usuario y dos atributos:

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
// mockserver-client no tiene una llamada para el proveedor: envía la configuración por HTTP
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

# el cliente de Python no tiene una llamada para el proveedor: envía la configuración por HTTP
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

El servidor responde `201 Created` con las expectativas que añadió; el cliente Java las devuelve como un
`Expectation[]`:

| `id` de la expectativa | Petición | Qué responde |
| --- | --- | --- |
| `saml.metadata` | `GET /saml/metadata` | los metadatos del proveedor de identidad |
| `saml.sso` | `/saml/sso`, cualquier método | inicio de sesión único: un formulario que envía una `Response` firmada al proveedor de servicio |
| `saml.slo` | `/saml/logout`, cualquier método | cierre de sesión único: un formulario que envía una `LogoutResponse` firmada |

## Apuntar tu proveedor de servicio a él

Dale a tu proveedor de servicio la URL de los metadatos. Los metadatos indican el entity ID del proveedor de identidad, su certificado
de firma, el formato del name ID y los endpoints de inicio y cierre de sesión único, ambos con el binding HTTP-POST:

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

Las direcciones de los endpoints se construyen a partir del entity ID, `idpEntityId`, cuyo valor por defecto es
`http://localhost:1080/saml/idp`. Cuando el servidor no está en `localhost:1080`, como en un contenedor con un puerto que eligió Docker,
pon en `idpEntityId` la dirección con la que tu proveedor de servicio llega a él
(`http://localhost:32768/saml/idp`), o el navegador será enviado al lugar equivocado.

En Spring Boot, el registro de un relying party solo necesita los metadatos:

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

## Iniciar la sesión de un usuario

El navegador lleva el `AuthnRequest` del proveedor de servicio a `/saml/sso` como el parámetro `SAMLRequest`, en la query
o en el cuerpo de un formulario, junto con el `RelayState` que eligió el proveedor de servicio. No hay página de inicio de sesión: el servidor responde de
inmediato con una página HTML cuyo formulario envía la `Response` firmada al assertion consumer service, y se envía solo.

Este bloque hace de navegador: envía un `AuthnRequest` mínimo, extrae el `SAMLResponse` del formulario y lo
decodifica:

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

Todo lo que verifica el proveedor de servicio está ahí:

- **La firma** cubre la aserción, es una firma XML envuelta (enveloped) con canonicalización exclusiva, y lleva el
  certificado que publican los metadatos. La `Response` que la rodea no está firmada.
- **`InResponseTo`**, en la `Response` y en la confirmación del sujeto, es el `ID` del `AuthnRequest`. La petición
  puede ser base64 simple (binding HTTP-POST) o comprimida con deflate y luego base64 (binding HTTP-Redirect). Sin
  `SAMLRequest`, o con uno cuyo `ID` no se puede leer, la respuesta no lleva `InResponseTo`, como una respuesta no solicitada.
- **La audiencia** es `spEntityId`, y el **destinatario** y el `Destination` son `assertionConsumerServiceUrl`. La URL de assertion consumer
  del propio `AuthnRequest`, si indica una, no se usa.
- **La ventana de validez** se abre en el momento de la emisión y se cierra `sessionDurationSeconds` después, en las condiciones,
  la confirmación del sujeto y la sesión.

El formulario también lleva el `RelayState` recibido, para que el proveedor de servicio pueda devolver al usuario a la página que
pidió. Cada petición recibe una respuesta nueva, con IDs nuevos.

## Cerrar la sesión de un usuario

El cierre de sesión único funciona igual: el navegador lleva el `LogoutRequest` del proveedor de servicio a `/saml/logout`, y
la respuesta es un formulario que envía una `LogoutResponse` a `spSingleLogoutServiceUrl`, con `RelayState`. La
`LogoutResponse` completa va firmada, con estado `Success` e `InResponseTo` igual al `ID` de la petición:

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

Para prescindir del cierre de sesión único, pon `sloServiceUrl` en `null`: los metadatos dejan de nombrar un servicio de cierre y el
proveedor no añade la expectativa `saml.slo`.

## Probar los caminos de fallo

Tres ajustes hacen que el proveedor emita respuestas que tu proveedor de servicio debe rechazar, para que compruebes que lo hace.
Cada uno se aplica a todas las respuestas que emite el proveedor:

| Ajuste | Qué hace mal la aserción |
| --- | --- |
| `expiredAssertion` | `NotOnOrAfter`, en las condiciones, la confirmación del sujeto y la sesión, es una hora anterior al momento de emisión |
| `wrongAudience` | la audiencia es `spEntityId` con `/wrong-audience` añadido |
| `tamperedSignature` | el valor de la firma de la aserción tiene cambiado su primer carácter, así que no se verifica |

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

Tu proveedor de servicio debería responder con un error al envío de cada una de estas respuestas, y dejar al usuario sin sesión.

## Cómo funciona el proveedor

### Un proveedor a la vez

Cada `PUT /mockserver/saml` añade sus expectativas bajo los mismos ids fijos, de modo que una segunda llamada sustituye al primer
proveedor. Un [reinicio](clearing-and-resetting.md) elimina el proveedor y sus expectativas. Un proveedor creado sin
cierre de sesión único deja en su sitio la expectativa `saml.slo` de uno anterior, que entonces responde `404`: reinicia antes de
cambiar, o bórrala por su id.

### La credencial de firma

Si no se proporciona una, el servidor genera en cada llamada un par de claves para `signingAlgorithm` y un certificado autofirmado
para ella, válido desde un día antes durante diez años. Un proveedor de servicio que guardó los metadatos de un proveedor anterior
tendrá entonces un certificado que ya no se verifica: haz que vuelva a leer los metadatos, o proporciona la credencial
para que se mantenga igual entre llamadas y reinicios:

- `signingPrivateKeyPem`: la clave privada, en PEM;
- `signingCertificatePem`: su certificado, en PEM, que llevan los metadatos y cada firma.

Se necesitan ambos; uno sin el otro se ignora y se genera una credencial. Un PEM que no se puede leer hace fallar la
llamada con `500`. El algoritmo debe ser adecuado para la clave: `RS256`, `RS384` o `RS512` para una clave RSA; `ES256`, `ES384` o
`ES512` para una clave EC. Un algoritmo que no sea ninguno de estos se toma como `RS256`.

## Configuración

El cuerpo de `PUT /mockserver/saml`; todos los campos son opcionales. La [referencia de la API](api.md) tiene el esquema.

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `idpEntityId` | `http://localhost:1080/saml/idp` | el entity ID del proveedor de identidad, el `Issuer` de cada mensaje; las rutas relativas de los endpoints se resuelven contra su esquema, host y puerto |
| `metadataUrl` | `/saml/metadata` | la ruta del endpoint de metadatos |
| `ssoServiceUrl` | `/saml/sso` | la ruta del endpoint de inicio de sesión único |
| `sloServiceUrl` | `/saml/logout` | la ruta del endpoint de cierre de sesión único; `null` lo omite |
| `spEntityId` | `http://localhost:8080/saml/sp` | el entity ID del proveedor de servicio: la audiencia de la aserción |
| `assertionConsumerServiceUrl` | `http://localhost:8080/saml/acs` | adónde se envía la `Response`: su `Destination` y el destinatario |
| `spSingleLogoutServiceUrl` | `http://localhost:8080/saml/slo` | adónde se envía la `LogoutResponse` |
| `subjectNameId` | `mock-user@example.com` | el usuario: el `NameID` del sujeto |
| `nameIdFormat` | `urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress` | el `Format` del `NameID`, también en los metadatos |
| `attributes` | ninguno | atributos de la aserción, un nombre y un valor cada uno |
| `sessionDurationSeconds` | `3600` | cuánto tiempo son válidas la aserción y la sesión |
| `signingAlgorithm` | `RS256` | `RS256`, `RS384`, `RS512`, `ES256`, `ES384` o `ES512` |
| `signingPrivateKeyPem`, `signingCertificatePem` | generadas | la credencial de firma ([La credencial de firma](#la-credencial-de-firma)) |
| `expiredAssertion` | `false` | emitir aserciones caducadas |
| `wrongAudience` | `false` | emitir aserciones para otra audiencia |
| `tamperedSignature` | `false` | emitir aserciones cuya firma no se verifica |

## Siguientes pasos

| Para | Lee |
| --- | --- |
| simular un proveedor OpenID Connect en su lugar | [Simular un proveedor OpenID Connect](oidc-provider.md) |
| simular la API de aprovisionamiento de usuarios a la que empuja el proveedor de identidad | [SCIM](../../../guide/scim.md) |
| crear el proveedor desde el panel | [Panel](dashboard.md) |
| iniciar un servidor por cada ejecución de pruebas, en un puerto que elige Docker | [Testcontainers](../../../guide/testcontainers.md) |
