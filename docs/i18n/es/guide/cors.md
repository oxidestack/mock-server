# CORS

<!-- languages:begin -->
[English](../../../guide/cors.md) · [Русский](../../ru/guide/cors.md) · [中文](../../zh/guide/cors.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/cors.md: 0fbe394704be -->

Una aplicación web que se ejecuta en un navegador solo puede llamar a mock-server cuando las respuestas del servidor
llevan las cabeceras CORS que ese navegador espera. Esta página muestra cómo activarlas en las respuestas que simulas,
cómo restringirlas a un solo origen y qué páginas web pueden usar la API propia del servidor, que se protege por
separado.

Los ejemplos siguen la aplicación de una sola página de una tienda, servida en `https://shop.example.com`, cuyo código
lee el carrito con `GET /cart` y, antes de enviar un `POST /checkout` con una cabecera personalizada, hace que el
navegador pida permiso primero:

```mermaid
sequenceDiagram
    accTitle: Un navegador pide permiso antes de una petición entre orígenes
    accDescr: La página en shop.example.com envía un OPTIONS de preflight a mock-server, recibe los métodos y cabeceras permitidos y luego envía el POST real.
    participant B as Navegador, página en https://shop.example.com
    participant M as mock-server
    B->>M: OPTIONS /checkout, Origin y Access-Control-Request-Method: POST
    M-->>B: 200, Access-Control-Allow-Origin y Allow-Methods
    B->>M: POST /checkout, Origin: https://shop.example.com
    M-->>B: 201, Access-Control-Allow-Origin: https://shop.example.com
```

El servidor mantiene dos políticas separadas:

| Peticiones a | Reciben cabeceras CORS | Se fija con |
| --- | --- | --- |
| Respuestas simuladas y proxeadas (el plano de datos) | solo cuando las activas | `enableCORSForAllResponses` y las propiedades `cors*` |
| La API propia del servidor, bajo `/mockserver/`, y sus WebSockets (el plano de control) | siempre, pero solo para páginas web en las que confía | `controlPlaneCorsAllowOrigin`, `controlPlaneTrustedHostSuffixes` |

## Dejar que una aplicación web lea respuestas simuladas

Simula el carrito:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/cart" },
  "httpResponse": { "body": "{\"items\": 2}" }
}'
```

La respuesta todavía no lleva cabeceras CORS, así que un navegador entregaría a la página un error en lugar del carrito:

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 12

{"items": 2}
```

Activa CORS para cada respuesta simulada y proxeada. En un servidor en marcha, envía el ajuste al endpoint de
configuración; se aplica a cada respuesta escrita después:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "enableCORSForAllResponses": true
}'
```

Para tenerlo desde el principio, fíjalo al arrancar el servidor, como variable de entorno de la imagen o como opción
`-D` del binario:

```sh nocheck
docker run --rm -p 1080:1080 -e MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES=true quay.io/oxidestack/mock-server:9.2.1
```

```sh nocheck
mock-server run -p 1080 -Dmockserver.enableCORSForAllResponses=true
```

Estos dos arrancan un servidor, por eso la comprobación de ejemplos no los ejecuta. Ahora la misma petición recibe de
vuelta el origen de la página, con los métodos y cabeceras que el navegador puede usar:

```bash
curl -i http://localhost:1080/cart -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-expose-headers: Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization
access-control-max-age: 0
connection: keep-alive
content-length: 12

{"items": 2}
```

Con las propiedades `cors*` en blanco, como aquí, el servidor devuelve el `Origin` que lleve la petición, y `*` cuando
no lleva ninguno. Entonces cualquier sitio web que visite un navegador puede leer las respuestas simuladas; eso es lo
que suele querer un entorno de pruebas, y [Permitir un solo origen](#permitir-un-solo-origen) lo restringe.

## Responder al preflight del navegador

Antes de una petición que no es un `GET` simple ni un envío de formulario, como un `POST` con cuerpo JSON o una cabecera
personalizada, el navegador envía un **preflight**: una petición `OPTIONS` con las cabeceras `Origin` y
`Access-Control-Request-Method`. Cuando ninguna expectativa coincide con un preflight, el servidor lo responde por sí
mismo, con `200` y las cabeceras CORS, en cualquier ruta:

```bash
curl -i -X OPTIONS http://localhost:1080/checkout \
  -H "Origin: https://shop.example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: X-Basket-Id"
```

```text
HTTP/1.1 200 OK
version: 9.2.0
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE
access-control-allow-headers: X-Basket-Id
access-control-expose-headers: X-Basket-Id
access-control-max-age: 0
connection: keep-alive
content-length: 0
```

Las cabeceras que el navegador pidió enviar (`Access-Control-Request-Headers`) se permiten y se exponen. Una expectativa
cuyo matcher no tiene `method`, o tiene `OPTIONS`, también coincide con el preflight, y entonces su acción lo responde:
da un método a tus expectativas cuando las llama un navegador.

## Permitir un solo origen

Fija `corsAllowOrigin` en el único origen donde se ejecuta tu aplicación, y restringe los métodos y cabeceras a los que
usa. Cada respuesta nombra entonces ese origen, sea cual sea el `Origin` de la petición, así que un navegador no deja
que ningún otro sitio la lea:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowOrigin": "https://shop.example.com",
  "corsAllowMethods": "GET, POST",
  "corsAllowHeaders": "Content-Type",
  "corsMaxAgeInSeconds": 600
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
access-control-allow-credentials: false
access-control-allow-methods: GET, POST
access-control-allow-headers: Content-Type
access-control-expose-headers: Content-Type
access-control-max-age: 600
```

Un preflight que pide más cabeceras sigue recibiéndolas, añadidas a `corsAllowHeaders`: uno que pida `X-Basket-Id` se
responde con `access-control-allow-headers: Content-Type, X-Basket-Id`. `corsMaxAgeInSeconds` permite que el navegador
reutilice la respuesta de un preflight durante ese número de segundos en lugar de preguntar de nuevo antes de cada
petición.

## Enviar cookies con peticiones entre orígenes

Una página que llama con `credentials: 'include'` (cookies o autenticación HTTP) necesita
`access-control-allow-credentials: true`, y el navegador rechaza entonces un origen `*`. Fija `corsAllowCredentials`, y
el servidor responde con el `Origin` propio de la petición en lugar de `corsAllowOrigin`:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{
  "corsAllowCredentials": true
}'
```

```bash
curl -i http://localhost:1080/cart -H "Origin: https://other.example.com"
```

```text
HTTP/1.1 200 OK
access-control-allow-origin: https://other.example.com
access-control-allow-credentials: true
access-control-allow-methods: GET, POST
```

> [!WARNING]
> Con credenciales activadas, la petición de cada origen se responde con ese mismo origen, así que cualquier sitio que
> visite un navegador puede leer las respuestas simuladas con las cookies de ese navegador. Úsalo donde los datos
> simulados no sean sensibles.

## Qué páginas web pueden usar la API propia del servidor

La API propia del servidor (toda ruta bajo `/mockserver/`, incluidos MCP y las métricas), el registro en vivo del panel
y el WebSocket de callbacks responden a un navegador solo cuando la página que envía la petición es una en la que el
servidor confía. Con `controlPlaneCorsAllowOrigin` en blanco, el valor por defecto, una página es de confianza cuando:

- está en `localhost`, `127.0.0.1` o `[::1]`, en cualquier puerto, por http o https: un servidor de desarrollo del
  front-end en `http://localhost:5173`, una prueba de navegador;
- la sirve el propio servidor, en el host y puerto a los que va la petición, como el panel, cuando ese host es
  `localhost`, una dirección IP, un nombre de una sola palabra (un nombre corto de servicio de Docker, Compose o
  Kubernetes como `http://mockserver:1080`) o un nombre que termina en `.svc`, `.svc.cluster.local` o `.internal`
  (`host.docker.internal`, un nombre DNS privado de un proveedor de nube).

Las herramientas que no son navegadores (curl, las bibliotecas cliente, los clientes HTTP de tus pruebas) no envían
`Origin` y no se ven afectadas. Los ajustes de las secciones anteriores no cambian nada aquí.

Una página en `localhost` recibe de vuelta su origen:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: http://localhost:5173"
```

Cualquier otra página se rechaza con `403`, antes de que el servidor trate la petición y antes de que una expectativa
pudiera responderla, sea cual sea su método. Su preflight se responde sin cabeceras `Access-Control-Allow-*`, así que el
navegador no envía la petición en absoluto. `Origin: null`, que envían los marcos aislados y las páginas abiertas desde
un archivo, también se rechaza.

```bash status=403
curl -i -X PUT http://localhost:1080/mockserver/status -H "Origin: https://shop.example.com"
```

```text
HTTP/1.1 403 Forbidden
content-type: text/plain; charset=utf-8
version: 9.2.0
connection: keep-alive
content-length: 98

Forbidden for control plane - this browser origin is not allowed (see controlPlaneCorsAllowOrigin)
```

Una conexión WebSocket desde una página así se rechaza del mismo modo.

### Dejar que otra página use la API

Cuando una página en otro host debe manejar el servidor, una herramienta de administración en
`https://admin.example.com` por ejemplo, pon su origen en `controlPlaneCorsAllowOrigin` al arrancar el servidor. La
lista sustituye el valor por defecto de `localhost`: nombra cada origen que necesites, separados por comas.

```sh nocheck
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN="https://admin.example.com, http://localhost:5173" \
  quay.io/oxidestack/mock-server:9.2.1
```

Solo se puede fijar al arrancar: `PUT /mockserver/configuration` lo ignora y registra una advertencia, de modo que una
petición al servidor no puede ampliar quién puede enviarle peticiones. `*` deja que cada sitio web lea y cambie el
servidor a través de los navegadores de sus visitantes; úsalo solo donde nada de lo alcanzable desde el servidor importe.

### Abrir el panel con otro nombre

El panel es una página que el servidor sirve por sí mismo, así que es de confianza con los nombres indicados arriba.
Si se llega a él con cualquier otro nombre, `https://mocks.example.com` detrás de un ingress por ejemplo, se rechaza
como una página ajena, aunque `controlPlaneCorsAllowOrigin` liste otros orígenes. O bien pon esa dirección en
`controlPlaneCorsAllowOrigin`, o bien, para un dominio privado que tu red resuelve (un dominio de clúster de Kubernetes
distinto de `cluster.local`, una zona corporativa), añade su terminación a `controlPlaneTrustedHostSuffixes`:

```sh nocheck
mock-server run -p 1080 -Dmockserver.controlPlaneTrustedHostSuffixes=corp.example
```

El panel en `https://mocks.corp.example` es entonces de confianza. Un sufijo cubre los nombres que hay debajo, no el
sufijo mismo; `corp.example`, `.corp.example` y `*.corp.example` significan lo mismo. Un sufijo público, uno bajo el
que cualquiera puede registrar un nombre (`com`, `co.uk`, `github.io`), no confía en nada: el servidor registra un error
para él al arrancar, y una advertencia para cualquier otra entrada que no pueda usar. Igual que la lista de orígenes,
queda fijo al arrancar.

### Contra qué protege la comprobación

La regla de confianza impide que otros sitios web usen la API y los WebSockets del servidor a través del navegador de
un visitante, incluso mediante **DNS rebinding**: un sitio malicioso apunta su propio nombre a la dirección del
servidor, para que su página parezca una que sirvió el servidor. Por eso una página servida con un nombre arbitrario no
es de confianza. La regla no detiene a:

- quien controla cómo resuelve nombres tu máquina (una red Wi-Fi hostil, un host que suplanta en tu red local, acceso de
  escritura al DNS de tu clúster), que puede redirigir cualquier nombre de confianza salvo una dirección IP o
  `localhost`;
- un ataque de rebinding a un nombre público en el que decidiste confiar;
- un sitio visitado en un navegador que usa el servidor como proxy, porque esa página es entonces del mismo origen que
  el servidor.

Donde pueda ocurrir cualquiera de estos casos, en un portátil con Wi-Fi público o donde se ejecutan páginas no fiables
en un navegador que llega al servidor, exige además la
[autenticación del plano de control](../../../guide/control-plane-auth.md).

Un preflight a una ruta que sirve la API del servidor (cualquier cosa bajo `/mockserver/`, y una ruta antigua sin prefijo
como `/reset` con un método que la API sirve allí) se responde bajo esta regla, nunca por una expectativa. Un preflight
para otro método en una ruta así, `POST /graphql` a una API GraphQL simulada por ejemplo, con el que no coincide ninguna
expectativa, se responde permitiendo solo ese método.

## Referencia

Cada propiedad se fija como variable de entorno, como opción `-Dmockserver.<name>=` o como línea del archivo de
propiedades ([Configuración](configuration.md)). Las propiedades del plano de datos también se pueden cambiar en un
servidor en marcha con `PUT /mockserver/configuration`; las dos del plano de control no.

| Propiedad | Variable de entorno | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | `false` | Añade las cabeceras CORS de abajo a cada respuesta simulada y proxeada. |
| `enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | `false` | Responde con las cabeceras CORS de abajo a un preflight con el que no coincide ninguna expectativa, en cualquier ruta. El servidor la activa él mismo con el primer preflight así, de modo que en la práctica está siempre activa. |
| `corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | en blanco | `access-control-allow-origin`. En blanco devuelve el `Origin` de la petición, o `*` si no lo hay. Se ignora mientras `corsAllowCredentials` esté activo. |
| `corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | en blanco | `access-control-allow-methods`. En blanco envía `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`. |
| `corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | en blanco | `access-control-allow-headers` y `access-control-expose-headers`, más las cabeceras que pide un preflight. En blanco, y sin que se pida nada, envía `Allow, Content-Encoding, Content-Length, Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`. |
| `corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | `false` | `access-control-allow-credentials`. Con `true`, el origen permitido es el `Origin` de la petición. |
| `corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | `0` | `access-control-max-age`: cuánto tiempo puede el navegador guardar en caché la respuesta de un preflight. `0` le pide que no lo haga. |
| `controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | en blanco | Los orígenes, separados por comas, que pueden usar la API propia del servidor y sus WebSockets. En blanco permite páginas en `localhost`, `127.0.0.1` y `[::1]`. Se fija solo al arrancar. |
| `controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | en blanco | Terminaciones de nombre, separadas por comas, en las que es de confianza una página que sirve el propio servidor. Los sufijos públicos se rechazan. Se fija solo al arrancar. |

## Adónde ir después

| Para | Lee |
| --- | --- |
| exigir un token, un certificado de cliente o una contraseña para la API propia del servidor | [Autenticación del plano de control](../../../guide/control-plane-auth.md) |
| servir las simulaciones por HTTPS, como esperan la mayoría de las aplicaciones web | [HTTPS y TLS](../../../guide/tls.md) |
| simular el flujo de inicio de sesión de una aplicación de navegador | [OAuth2](../../../guide/oauth2.md) |
| fijar cualquier propiedad y ver cómo se lee su valor | [Configuración](configuration.md) |
