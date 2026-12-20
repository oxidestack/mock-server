# Autenticación del plano de control

<!-- languages:begin -->
[English](../../../guide/control-plane-auth.md) · [Русский](../../ru/guide/control-plane-auth.md) · [中文](../../zh/guide/control-plane-auth.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/control-plane-auth.md: d7c5ced285c9 -->

<!-- example-env: MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read -->

Por defecto, cualquiera que pueda llegar al puerto del servidor puede crear expectativas, leer todas las peticiones
grabadas y restablecer el servidor. Eso conviene a un servidor en tu portátil que vive lo que dura una ejecución de
pruebas. Un servidor compartido por un equipo, o al que otras máquinas pueden llegar, debería preguntar quién llama a su
propia API (el **plano de control**, todas las rutas bajo `/mockserver/`) y qué puede hacer cada llamante. Esta página lo
configura y después enumera los ajustes que refuerzan el resto de un servidor compartido.

Los ejemplos siguen el servidor de pruebas compartido de un equipo: el pipeline de CI, usuario `ci`, carga expectativas y
restablece el servidor; los desarrolladores, usuario `viewer`, solo pueden mirar lo que grabó.

```mermaid
flowchart TD
    accTitle: Las comprobaciones que pasa una petición al plano de control
    accDescr: Una petición bajo /mockserver/ se comprueba por su origen en el navegador, luego por las credenciales y después por el rol del llamante, antes de que el servidor la procese.
    R["PUT /mockserver/expectation"] --> O{"¿Enviada por una página de navegador en la que el servidor no confía?"}
    O -->|sí| F1["403 Forbidden"]
    O -->|no| A{"¿Certificado, token o contraseña válidos?"}
    A -->|no| U["401 Unauthorized"]
    A -->|sí| Z{"¿El rol del llamante permite esta operación?"}
    Z -->|no| F2["403 Forbidden"]
    Z -->|sí| H["El servidor la procesa"]
```

La primera comprobación, sobre el `Origin` del navegador, está siempre activa: [CORS](cors.md) la describe. Las otras dos
están desactivadas hasta que las actives, como se explica a continuación. Las peticiones que tu código envía a rutas
simuladas (el **plano de datos**) no pasan por ninguna de ellas.

## Exigir una contraseña para la API

La autenticación HTTP Basic es la más rápida de configurar: un nombre de usuario y una contraseña, que puede enviar cualquier
cliente HTTP y navegador. El servidor nunca guarda la contraseña en sí, solo un hash de ella. Genera uno por usuario con
`htpasswd`:

```sh nocheck
htpasswd -nbB -C 12 ci 'tea-for-two'
```

```text
ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi
```

Inicia el servidor con los usuarios, separados por `;`. El tercer campo de cada uno, después del hash, es opcional: nombra
los grupos a los que pertenece el usuario, que usa [Dar un rol a cada llamante](#dar-un-rol-a-cada-llamante).

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
  -e 'MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS=ci:$2y$12$BKffwgR45ahn5240a85xx.U0vhYHStyqM0aqHU/tw9APDEPiYnqdi:qa-team;viewer:$2y$12$q/UamLssYdskF8iEtBdOTuzbt01h9Ss35yuAncGbBbMko10bvHb42:viewers' \
  -e MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED=true \
  -e MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING=qa-team=mutate,viewers=read \
  quay.io/oxidestack/mock-server:9.3.0
```

El servidor acepta credenciales Basic solo por HTTPS, que sirve en el mismo puerto que HTTP. Crea una expectativa como `ci`;
`-k` acepta el certificado propio del servidor ([HTTPS y TLS](tls.md) explica cómo confiar en él en su lugar):

```bash status=201
curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Sin credenciales, la petición se rechaza con `401` y un desafío, de modo que un navegador que abre el panel por HTTPS pide el
nombre de usuario y la contraseña:

```bash status=401
curl -ski -X PUT https://localhost:1080/mockserver/reset
```

```text
HTTP/2 401
www-authenticate: Basic realm="MockServer control plane", charset="UTF-8"
content-type: text/plain; charset=utf-8

Unauthorized for control plane - no basic authorization header found
```

Las mismas credenciales por HTTP sin cifrar también se rechazan, sin desafío, para que a un navegador nunca se le pida enviar
la contraseña sin cifrar:

```bash status=401
curl -s -u 'ci:tea-for-two' -X PUT http://localhost:1080/mockserver/reset
```

```text
Unauthorized for control plane - basic authentication requires TLS
```

Las rutas simuladas siguen abiertas; tu código bajo prueba no necesita credenciales:

```bash
curl -s http://localhost:1080/inventory/42
```

### Desde el código de las pruebas

Cada cliente envía las credenciales en cada petición al plano de control, y en los WebSockets que abre para callbacks y
puntos de interrupción. Conéctate por TLS, como exige el servidor:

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

### Qué hace el servidor con las contraseñas

- **Solo hashes.** Una contraseña en texto plano se rechaza, y también un formato de hash desconocido: bcrypt (`$2y$`,
  `$2b$`, `$2a$`, de `htpasswd -B`), argon2 (`$argon2id$`, `$argon2i$`, `$argon2d$`, de la herramienta `argon2`) o PBKDF2
  (`$pbkdf2-sha256$`, `$pbkdf2-sha512$`, de passlib de Python).
- **Factores de trabajo razonables.** Cada comprobación se ejecuta mientras una petición espera, así que el servidor acepta
  bcrypt con coste de 4 a 16, PBKDF2 de 10 000 a 10 000 000 de iteraciones y argon2 hasta 256 MiB, 16 pasadas y 16 carriles.
  Al arrancar avisa de un hash más débil que bcrypt con coste 10, PBKDF2-SHA256 con 600 000 iteraciones o argon2id con 19 MiB
  y 2 pasadas; `htpasswd -B` a secas usa coste 5, de ahí `-C 12`.
- **Negativa a arrancar.** Con la autenticación Basic activada, el servidor no arranca si no hay ningún usuario configurado,
  o si una entrada tiene un formato incorrecto o un factor de trabajo fuera de rango.
- **Adivinar más despacio.** Tras 5 contraseñas incorrectas desde una misma dirección, esa dirección espera antes de su
  siguiente intento: 1 segundo, duplicándose hasta 60. Un usuario que ya inició sesión no se ve frenado, pero los clientes
  tras una misma dirección compartida (una pasarela NAT, un balanceador de carga) comparten la espera para nuevos inicios de
  sesión.
- **Nada en los logs.** El endpoint de configuración nunca devuelve los usuarios, y las peticiones al plano de control se
  registran (en `retrieve`, el panel y el log) con sus credenciales enmascaradas. En `TRACE` el servidor también imprime en
  la consola el tráfico de red en bruto, cabeceras incluidas: no uses `TRACE` donde esa salida se comparta.

Para más de unos pocos usuarios, guárdalos en un archivo con el formato que escribe `htpasswd -B`, un `name:hash[:groups]`
por línea, `#` para comentarios, y apunta `controlPlaneBasicAuthenticationUsersFile` a él. Los usuarios del archivo y los de
`controlPlaneBasicAuthenticationCredentials` se combinan. Haz que el archivo solo pueda leerlo el usuario con el que corre el
servidor.

## Dar un rol a cada llamante

Con `controlPlaneAuthorizationEnabled`, cada operación del plano de control necesita un **rol**, y
`controlPlaneScopeMapping` da roles a los grupos de los usuarios Basic, o a los scopes y grupos que lleva un token
[OIDC](#aceptar-tokens-de-tu-proveedor-de-identidad). El servidor de esta página asigna `qa-team=mutate` y `viewers=read`.
`viewer` puede listar las expectativas:

```bash
curl -sk -u 'viewer:look-only' -X PUT "https://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS"
```

pero no eliminarlas:

```bash status=403
curl -sk -u 'viewer:look-only' -X PUT https://localhost:1080/mockserver/clear -d '{ "path": "/inventory/42" }'
```

```text
Forbidden for control plane
```

Los roles están anidados: cada uno permite todo lo que permite el anterior.

| Rol | Permite |
| --- | --- |
| `read` | Todo `GET`, y los `PUT` que solo leen: `retrieve` (salvo con `extractBodiesLargerThan` o `forwardUnmatchedTo`, que cambian el estado), `verify`, `verifySequence`, `verifySLO`, `diff`, `explain`, `explainUnmatched`, `debugMismatch`, `lint`, `files/retrieve`, `files/list`, el panel. |
| `mutate` | Todo lo demás: `expectation`, `clear`, `reset`, `configuration`, `chaosExperiment`, `template/test`, los endpoints de LLM. |
| `admin` | Lo mismo que `mutate` hoy; reservado para futuras operaciones administrativas. |

- **Cerrado por defecto.** Un llamante cuyos grupos no se asignan a ningún rol no puede hacer nada; un rol vacío o
  desconocido no concede nada.
- **Varios grupos:** gana el rol más alto entre ellos. Un usuario que está en `viewers` y en `qa-team` obtiene `mutate`.
- **El motivo se queda en el servidor.** Un llamante rechazado recibe `403` y `Forbidden for control plane`; el log dice qué
  rol tenía y cuál necesitaba. Con el log de auditoría activado, los rechazos se registran con `outcome=FORBIDDEN` y el resto
  con `outcome=AUTHORIZED`.
- **Necesita un llamante conocido.** Los roles proceden de usuarios Basic y de tokens OIDC; sin ninguno de los dos
  configurado no hay nada que autorizar.

## Aceptar tokens de tu proveedor de identidad

Cuando tu organización ya emite tokens de acceso OpenID Connect, el servidor puede aceptarlos en lugar de contraseñas.
Indica el emisor (issuer) y la audiencia (audience) que llevan los tokens para este servidor; el servidor encuentra las
claves de firma del proveedor mediante su documento de descubrimiento, `{issuer}/.well-known/openid-configuration`, salvo que
des su dirección en `controlPlaneOidcJwksUri` (una URL o un archivo):

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED=true \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER=https://login.example.com \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE=mock-server \
  -e MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES=mocks \
  quay.io/oxidestack/mock-server:9.3.0
```

Entonces el llamante envía `Authorization: Bearer <token>`. El servidor comprueba la firma, el emisor, la audiencia, la
caducidad y los scopes del token, y registra su sujeto (`sub`) como llamante en el log de auditoría. Exige a la
configuración estas reglas y, mientras una no se cumple, rechaza toda petición al plano de control con `401`:

- Se define al menos el emisor o la audiencia; de lo contrario valdría cualquier token firmado con esas claves, sea para
  quien sea.
- El emisor y la dirección de las claves usan `https://`; `http://` sin cifrar se acepta solo para `localhost` y direcciones
  de loopback.
- Los tokens llevan una caducidad (`exp`) y se firman con un algoritmo asimétrico (RS\*, PS\*, ES\*, EdDSA); los tokens HMAC
  y sin firma se rechazan.

Un llamante rechazado recibe solo `Unauthorized for control plane`; el emisor, la audiencia o los scopes esperados se
escriben en el log del servidor, no se envían al llamante. Los scopes se leen del claim `scope` como cadena separada por
espacios; define `controlPlaneOidcScopeClaim` para leer otro claim, como un array en `scp`, `roles` o `groups`. Esos valores
son también los que `controlPlaneScopeMapping` asigna a roles.

Los clientes envían un token con `withControlPlaneJWT(token)` en Java (o un `Supplier<String>`, que se vuelve a consultar en
cada petición, de modo que el token pueda renovarse), `bearerToken` o `bearerTokenSupplier` en las opciones del cliente de
Node, y `control_plane_bearer_token` o `control_plane_bearer_token_supplier` en Python.

## Aceptar JWT firmados con tus propias claves

Sin un proveedor de identidad, firma tú mismo los tokens y entrega al servidor las claves públicas como un JSON Web Key Set,
un archivo o una URL:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneJWTAuthenticationRequired=true \
  -Dmockserver.controlPlaneJWTAuthenticationJWKSource=/etc/mock-server/jwks.json \
  -Dmockserver.controlPlaneJWTAuthenticationExpectedAudience=mock-server \
  -Dmockserver.controlPlaneJWTAuthenticationRequiredClaims=scope \
  -Dmockserver.controlPlaneJWTAuthenticationMatchingClaims=sub=ci
```

Una petición necesita `Authorization: Bearer <token>` con un token firmado por una de esas claves. Con los ajustes
anteriores, el token también debe estar destinado a `mock-server`, llevar un claim `scope` y tener `sub` igual a `ci`. Una
petición rechazada recibe `401` con el motivo:

```text
Unauthorized for control plane - JWT audience rejected: [billing]
Unauthorized for control plane - Expired JWT
Unauthorized for control plane - JWT missing required claims: [scope]
Unauthorized for control plane - JWT sub claim has value bob, must be ci
```

La audiencia se comprueba solo cuando `controlPlaneJWTAuthenticationExpectedAudience` está definido. Los clientes envían el
token como en OIDC más arriba. Para emitir tokens de prueba desde un proveedor de identidad simulado, consulta
[OAuth2](oauth2.md).

## Exigir un certificado de cliente

Con TLS mutuo en el plano de control, un llamante demuestra quién es con un certificado de cliente firmado por una CA que tú
eliges. Da al servidor el certificado de esa CA, o una cadena de ellos, en un archivo PEM:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.controlPlaneTLSMutualAuthenticationRequired=true \
  -Dmockserver.controlPlaneTLSMutualAuthenticationCAChain=/etc/mock-server/team-ca.pem
```

```sh nocheck
curl -sk --cert ci-runner.pem --key ci-runner.key -X PUT https://localhost:1080/mockserver/reset
```

Una petición sin certificado, o por HTTP sin cifrar, recibe `401` con `no client certificates found`; una con un certificado
que la CA no firmó recibe `no client certificates can be validated by control plane CA`. [HTTPS y TLS](tls.md) muestra cómo
crear la CA y el certificado de cliente. El servidor comprueba solo el certificado cuya clave usó el cliente:

- está firmado por una CA de la cadena, directamente o mediante certificados de CA intermedios que el cliente envía después
  de él; otros certificados que el cliente envía solo ayudan a encontrar ese camino y nunca son de confianza por sí mismos;
- él y cada intermedio están en vigor;
- no es un certificado de CA, no es autofirmado (aunque lo pongas en la cadena) y no es uno de los certificados de la cadena;
- si indica usos de clave, estos incluyen firma digital; si indica usos extendidos de clave, estos incluyen autenticación de
  cliente.

Sin cadena, el servidor confía en los certificados de cliente firmados por su propia CA (`certificateAuthorityCertificate`, o
la que crea con `dynamicallyCreateCertificateAuthorityCertificate`). Nunca confía para esto en la CA incluida con él, porque
la clave privada de esa CA es pública y cualquiera podría firmar con ella: el servidor no arranca con mTLS del plano de
control activado, sin cadena y con la CA incluida como propia, ni con la CA incluida en la cadena. En ambos casos imprime su
modo de uso y termina. Un `PUT /mockserver/configuration` que condujera a ello al cambiar la CA del servidor se responde con
`400`, indicando qué definir en su lugar.

El cliente Java presenta un certificado mediante su `ClientConfiguration`: define `controlPlaneTLSMutualAuthenticationRequired`,
`controlPlanePrivateKeyPath`, `controlPlaneX509CertificatePath` (el certificado de cliente, con los intermedios después) y
`controlPlaneTLSMutualAuthenticationCAChain` (las CA en las que confía para el certificado propio del servidor), y pásala a
`new MockServerClient(configuration, host, port)`. El cliente de Node acepta `clientCertPemFilePath` y
`clientKeyPemFilePath` en sus opciones; el de Python, `client_cert_path` y `client_key_path`.

## Autenticación del plano de control

Cómo se combinan los métodos anteriores y qué cubren:

- **mTLS, JWT y OIDC se suman.** Cada uno que esté activado debe pasar; mTLS se comprueba primero.
- **Basic es una alternativa.** Con Basic activado junto a cualquiera de ellos, una petición pasa con credenciales Basic
  válidas, o superando todos los demás métodos activados. Los scripts pueden usar una contraseña mientras los servicios
  conservan sus tokens.
- **Fijado al arrancar.** Todo ajuste de esta página que decide quién puede llamar o qué puede hacer (los ajustes de mTLS,
  JWT, OIDC y Basic, `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`) se lee cuando arranca el servidor. Un
  `PUT /mockserver/configuration` que cambie uno se responde, pero el valor se ignora y el log lo dice, de modo que quien
  pueda llegar al endpoint de configuración no puede desactivar la autenticación ni darse un rol:

  ```bash
  curl -sk -o /dev/null -u 'ci:tea-for-two' -X PUT https://localhost:1080/mockserver/configuration -d '{
    "controlPlaneBasicAuthenticationRequired": false
  }'
  ```

  ```bash status=401
  curl -sk -X PUT https://localhost:1080/mockserver/reset
  ```

- **Qué cubre.** Todas las rutas bajo `/mockserver/`: expectativas, clear, reset, verify, retrieve, `bind`, `stop`, el panel y
  su WebSocket en vivo, el endpoint de métricas y el endpoint MCP (`/mockserver/mcp`).
- **Qué deja abierto.** `/mockserver/status` y `/mockserver/ready` responden sin credenciales, así que las comprobaciones de
  salud no las necesitan:

  ```bash
  curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status
  ```

- **Las sesiones MCP** se autentican, pero los roles no se comprueban por herramienta: trata a cualquier llamante MCP
  autenticado como capaz de modificar el servidor.
- **El panel en un navegador** no puede adjuntar un token bearer a su WebSocket: tras JWT u OIDC, sírvelo mediante un proxy
  inverso que autentique, o usa Basic o TLS mutuo.

## Proteger las rutas simuladas y el proxy

Las comprobaciones anteriores protegen el plano de control. Dos ajustes distintos protegen el resto:

- **Las rutas simuladas.** `dataPlaneAuthenticationRequired` y las propiedades `dataPlane*` hacen que toda petición del plano
  de datos lleve credenciales HTTP Basic, un token bearer o una clave de API, sea cual sea la forma de iniciar el servidor.
  La simulación de DNS no está cubierta. [Configuración](configuration.md) enumera las propiedades.
- **El proxy.** Con `proxyAuthenticationUsername`, `proxyAuthenticationPassword` y, opcionalmente,
  `proxyAuthenticationRealm` definidos, el servidor responde a un `CONNECT` o a una petición con proxy que carezca de
  credenciales `Proxy-Authorization` válidas con `407 Proxy Authentication Required` y
  `Proxy-Authenticate: Basic realm="…"`. El nombre del esquema `Basic` puede ir en cualquier caso ASCII, con uno o más
  espacios antes del token; el token se compara de forma exacta. Una petición a otro host en forma absoluta
  (`GET http://other/…`) se rechaza antes de comparar con ninguna expectativa. La cabecera `Proxy-Authorization` se
  elimina una vez comprobada, así que no aparece en el registro, en `retrieve`, en las grabaciones ni en el
  handshake de WebSocket con proxy.

El `withProxyConfiguration()` del cliente Java es otra cosa: establece cómo llega el cliente al servidor a través de un proxy
de tu red, y no añade autenticación al servidor ([Clientes](clients.md)).

## Reforzar un servidor compartido

La autenticación es una capa. Para un servidor al que otros pueden llegar:

- mantén el puerto fuera de las redes que no lo necesitan, o enlázalo a loopback;
- inicia el servidor justo antes de las pruebas y deténlo después;
- limita el acceso del navegador al plano de control a los orígenes que lo necesitan ([CORS](cors.md));
- exige certificados de cliente en cada conexión, plano de datos incluido ([HTTPS y TLS](tls.md));
- define los valores siguientes.

Al arrancar, el servidor avisa de cada uno de `localBoundIP`, `attemptToProxyIfNoMatchingExpectation`,
`forwardProxyBlockPrivateNetworks` y de los límites de análisis de peticiones que no esté definido, indicando el valor que
tomará por defecto una futura versión mayor. Cada uno se define como variable de entorno, como opción
`-Dmockserver.<name>=` o como una línea del archivo de propiedades ([Configuración](configuration.md)).

| Ajuste | Valor | Efecto |
| --- | --- | --- |
| `localBoundIP` | `127.0.0.1` | Escucha solo en loopback. En un contenedor, deja `0.0.0.0` y restringe el acceso en el contenedor, la red o el orquestador. |
| `attemptToProxyIfNoMatchingExpectation` | `false` | Una petición con la que no coincide ninguna expectativa recibe `404` en lugar de reenviarse al host que nombra. |
| `forwardProxyBlockPrivateNetworks` | `true` | El reenvío y el proxy rechazan destinos que se resuelven a loopback, link-local, privadas (RFC 1918), NAT de operador (`100.64.0.0/10`) o direcciones de metadatos de la nube como `169.254.169.254`. Fijado al arrancar. |
| `forwardProxyAllowedHosts`, `forwardProxyDeniedHosts` | `api.example.com,*.partner.example`; `10.0.0.0/8` | Los reenvíos, las peticiones con proxy y reproducidas, los webhooks y las descargas de OpenAPI por URL van solo a los hosts listados, o nunca a los hosts, dominios y bloques CIDR denegados; la lista de denegación gana. Un bloque CIDR también se compara con la dirección a la que se resuelve un nombre cuando el servidor se conecta directamente. Fijado al arrancar. |
| `forwardProxyTLSX509CertificatesTrustManagerType` | `JVM`, o `CUSTOM` con `forwardProxyTLSCustomTrustX509Certificates` | Comprueba los certificados HTTPS de origen con un conjunto estándar de raíces de confianza, o con tu paquete de CA. El valor por defecto, `ANY`, confía en todos los certificados. |
| `tlsAllowInsecureProtocols` | `false` (el valor por defecto) | Negocia solo TLS 1.2 y 1.3. `tlsProtocols=TLSv1.3` exige 1.3. |
| `maxInitialLineLength` | `8192` | Limita la línea de petición. El valor por defecto es 64 KiB. |
| `maxHeaderSize` | `16384` | Limita las cabeceras de la petición, sobre HTTP/1.1, HTTP/2 y HTTP/3 (donde la URL cuenta como cabecera), y las cabeceras de respuesta leídas de un origen. El valor por defecto es 256 KiB. |
| `maxChunkSize` | `16384` | Limita un fragmento de un cuerpo fragmentado (chunked). |
| `maxRequestBodySize`, `maxResponseBodySize` | tus cargas más grandes | Limitan los cuerpos. |
| `metricsEnabled` | `false` (el valor por defecto) | Ningún endpoint de métricas. |
| `velocityDisallowClassLoading` | `true` (el valor por defecto) | Las plantillas Velocity no pueden cargar clases. |

`JVM` confía en las raíces de un almacén de confianza estándar de Java, comprobadas por la propia biblioteca TLS de este
servidor ([divergencias](../../../divergences.md)). Las plantillas de respuesta se escriben en Velocity o Mustache; una
plantilla de JavaScript no se ejecuta, así que los ajustes `javascript*` no tienen efecto ([Plantillas de
respuesta](response-templates.md)).

### Proteger el endpoint de extracción de métricas

`/mockserver/metrics` está desactivado salvo que `metricsEnabled` esté activado; entonces forma parte del plano de control, y
una vez activada la autenticación el recolector necesita credenciales como cualquier otro llamante. Con la autenticación
desactivada, cualquiera que pueda llegar al puerto puede leer sus etiquetas: los hosts a los que reenvía el servidor
(`upstream_host`, solo el host, como máximo 500 valores distintos, el resto como `_other`) y, con la [simulación de respuestas
de LLM](llm-response-mocking.md), el proveedor y el modelo de las series de tokens y coste. Para mantenerlo cerrado, déjalo
desactivado, admite solo a tu recolector en la red (una regla de cortafuegos, una `NetworkPolicy` de Kubernetes), o envía en
su lugar las métricas con OpenTelemetry (`otelMetricsEnabled`) o escritura remota de Prometheus
(`prometheusRemoteWriteEnabled`), que no necesitan endpoint ([Observabilidad](observability.md)).

```bash status=404
curl -sk -o /dev/null -u 'ci:tea-for-two' https://localhost:1080/mockserver/metrics
```

## Referencia

Cada ajuste se lee solo al arrancar. La variable de entorno es el nombre de la propiedad en mayúsculas con `_` entre
palabras, con el prefijo `MOCKSERVER_`, salvo donde la tabla la nombra.

| Propiedad | Por defecto | Significado |
| --- | --- | --- |
| `controlPlaneBasicAuthenticationRequired` | `false` | Aceptar credenciales Basic en el plano de control. |
| `controlPlaneBasicAuthenticationCredentials` | vacío | Usuarios, `name:hash[:groups]`, separados por `;` o saltos de línea. El endpoint de configuración nunca los devuelve. |
| `controlPlaneBasicAuthenticationUsersFile` | vacío | Un archivo de usuarios con el mismo formato, combinado con lo anterior. |
| `controlPlaneBasicAuthenticationAllowInsecure` | `false` | Aceptar credenciales Basic por HTTP sin cifrar. Solo para pruebas en una red privada; el servidor avisa al arrancar. Tras un proxy que termina TLS, haz que se conecte al servidor por HTTPS. |
| `controlPlaneAuthorizationEnabled` | `false` | Exigir un rol para cada operación del plano de control. |
| `controlPlaneScopeMapping` | vacío | Pares `group=role` separados por comas: `platform-admins=admin,qa-team=mutate,viewers=read`. |
| `controlPlaneOidcAuthenticationRequired` | `false` | Exigir un token de acceso OIDC. |
| `controlPlaneOidcIssuer` | vacío | El `iss` exigido; también donde se descubren las claves. |
| `controlPlaneOidcJwksUri` | vacío | Las claves del proveedor, una URL o un archivo; se descubren a partir del emisor cuando está vacío. |
| `controlPlaneOidcAudience` | vacío | El `aud` exigido. |
| `controlPlaneOidcRequiredScopes` | vacío | Scopes que un token debe llevar todos, separados por comas. |
| `controlPlaneOidcScopeClaim` | `scope` | El claim que contiene los scopes: una cadena separada por espacios, o un array. |
| `controlPlaneJWTAuthenticationRequired` | `false` | Exigir un JWT firmado por una clave de la fuente JWK. |
| `controlPlaneJWTAuthenticationJWKSource` | vacío | El JSON Web Key Set, un archivo o una URL. |
| `controlPlaneJWTAuthenticationExpectedAudience` | vacío | El `aud` exigido; no se comprueba cuando está vacío. |
| `controlPlaneJWTAuthenticationRequiredClaims` | vacío | Claims que deben estar presentes, separados por comas: `scope,sub`. |
| `controlPlaneJWTAuthenticationMatchingClaims` | vacío | Claims que deben tener un valor, `name=value` separados por comas: `sub=ci,scope=internal`. |
| `controlPlaneTLSMutualAuthenticationRequired` | `false` | Exigir un certificado de cliente en las peticiones al plano de control. |
| `controlPlaneTLSMutualAuthenticationCAChain` | vacío | Las CA que firman los certificados de cliente, PEM. Variable de entorno `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`. |
| `controlPlanePrivateKeyPath` | vacío | Para el cliente Java: la clave que presenta. Variable de entorno `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`. |
| `controlPlaneX509CertificatePath` | vacío | Para el cliente Java: el certificado que presenta, con los intermedios después. Variable de entorno `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`. |

En una JVM que ejecuta el cliente Java, `controlPlaneTLSMutualAuthenticationCAChain` es también el único conjunto de CA en el
que el cliente confía para el certificado del servidor, así que debe incluir la CA que firmó ese certificado. Cuando el
cliente y un lanzador que inicia el servidor comparten la propiedad en una misma JVM, da al servidor una CA propia
(`certificateAuthorityCertificate`, `certificateAuthorityPrivateKey`) y ponla en la cadena.

## Adónde ir después

| Para | Lee |
| --- | --- |
| crear la CA y los certificados de cliente, y servir HTTPS | [HTTPS y TLS](tls.md) |
| elegir qué páginas web pueden llamar al plano de control | [CORS](cors.md) |
| simular el proveedor de identidad que emite tus tokens | [OAuth2](oauth2.md) |
| registrar en un log de auditoría quién llamó al plano de control | [Configuración](configuration.md) |
