# Migrar desde MockServer

<!-- languages:begin -->
[English](../../../guide/migrating.md) · [Русский](../../ru/guide/migrating.md) · [中文](../../zh/guide/migrating.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/migrating.md: d7c54c9f51b0 -->

Esta página es para un equipo que hoy ejecuta MockServer y quiere poner este servidor en su lugar. Para la mayoría de
las suites el cambio se reduce a un nombre de imagen: mock-server responde como MockServer 9.4.1, en el mismo puerto,
con la misma API, la misma configuración y los mismos clientes. La primera parte explica cómo migrar y qué comprobar
antes; la segunda enumera lo que cambió MockServer 9, que encontrarás si vienes de MockServer 8 o anterior, sea cual
sea de los dos servidores al que te pases. Los cambios propios de este servidor, versión por versión, están en
[Actualización](upgrading.md).

```mermaid
flowchart TD
    accTitle: Migración de un proyecto de MockServer a mock-server
    A[Ejecutar mock-server migrate sobre el proyecto] --> B{¿Hay bloqueos o acciones en el informe?}
    B -->|sí| C[Corregirlos: opciones de JVM, clases Java, lanzadores]
    B -->|no| D[Cambiar el nombre de la imagen]
    C --> D
    D --> E{¿Las pruebas arrancan el servidor en su JVM?}
    E -->|sí| F[Poner el lanzador Java en lugar de mockserver-netty]
    E -->|no| G[Ejecutar la suite]
    F --> G
    G --> H{¿Se viene de MockServer 8 o anterior?}
    H -->|sí| I[Revisar la tabla de cambios de MockServer 9]
```

## Averiguar qué hay que cambiar

`mock-server migrate` lee un proyecto (archivos de Compose, manifiestos de Kubernetes, valores de Helm, archivos de
propiedades, Dockerfiles) e informa de cada ajuste que solo entiende una JVM, con lo que este servidor hace con él.
Toma un archivo de Compose que ejecuta MockServer con una propiedad pasada mediante `JAVA_TOOL_OPTIONS`:

```yaml
services:
  inventory:
    image: mockserver/mockserver:9.2.0
    ports:
      - "1080:1080"
    environment:
      JAVA_TOOL_OPTIONS: -Dmockserver.logLevel=WARN
```

```sh
mock-server migrate .
```

```text
docker-compose.yml
    3  rewrite  image.reference          mockserver/mockserver:9.2.0: maps to the mock-server image (same port, environment, arguments and /config layout); the reference is rewritten once the image has a published name, until then use the locally built mock-server
    7  rewrite  jvm.options.property     JAVA_TOOL_OPTIONS -Dmockserver.logLevel=WARN -> MOCKSERVER_LOG_LEVEL=WARN
summary: 2 rewrite, 0 warn, 0 action, 0 blocker  (run with --write to apply the rewrites)
```

Cada hallazgo es un `rewrite` (mecánico, aplicado por `--write`, que conserva el original como `<archivo>.orig`), un
`warn`, una `action` para ti o un `blocker`. Las opciones más importantes:

| Opción | Qué hace |
| --- | --- |
| `--write` | aplica las reescrituras en el sitio; `--no-backup` no conserva copias `.orig` |
| `--out DIR` | escribe los archivos reescritos bajo `DIR` y deja intactas las entradas |
| `--helm-values FILE` | lee un archivo de valores del chart de Helm de MockServer |
| `--env` | comprueba también el entorno del proceso que lo ejecuta |
| `--fail-on SEVERITY` | termina con `1` mientras quede un hallazgo de esa gravedad o superior, para hacer fallar un paso de CI (por omisión `warn`) |
| `--format json` | el informe en JSON |

`mock-server migrate --help` enumera el resto. La línea de comandos de MockServer no tiene `migrate`.

Lo que `migrate` señala, el propio servidor lo ignora: las opciones de JVM (`JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `-Xmx` y
las demás), las clases Java de `/libs` y los archivos de configuración de registro. Al arrancar imprime una sola
advertencia con los que encuentra ([Configuración](configuration.md)).

## Cambiar la imagen

La imagen ocupa el lugar de la de MockServer sin cambios: el puerto `1080`, las variables de entorno `MOCKSERVER_*`, los
argumentos de la línea de comandos y el directorio `/config` son los mismos.

```sh
# antes
docker run -d -p 1080:1080 mockserver/mockserver:9.2.0
# después
docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

En Testcontainers, dale al módulo esta imagen y decláralo sustituto con
`asCompatibleSubstituteFor("mockserver/mockserver")` ([Testcontainers](testcontainers.md)). Con Helm, usa el chart de
este proyecto o pon esta imagen en el de MockServer ([Helm y Kubernetes](kubernetes.md)). Las bibliotecas cliente no
necesitan cambios ([Clientes](clients.md)), con una regla para el cliente Java: **el cliente Java debe coincidir con la
versión mayor y menor de la imagen, o hay que fijar `reportedVersion`.** El cliente Java rechaza un servidor que informa
otra versión mayor y menor que la suya, y esta imagen informa 9.4.1, como la de MockServer. Un conjunto de pruebas fijado a
un cliente 5.x, 9.1, 9.2 o 9.3 pasa al cliente 9.4 o fija en la imagen `MOCKSERVER_REPORTED_VERSION=5.15.0` (la versión de su
cliente) ([`reportedVersion`](configuration.md#versión-informada)); los demás clientes no comprueban la versión
([Compatibilidad de los clientes](client-compatibility.md)).

Dos cosas de la imagen son distintas:

- **Una imagen, sin variantes.** HTTP/3 y el clustering están en todas las imágenes; no hay etiquetas `-http3`,
  `clustered-` ni `graaljs`, ni `image.variant` en Helm.
- **La comprobación de salud** es el subcomando `healthcheck` del propio binario, no el script
  `/mockserver-healthcheck` de MockServer. Una sonda propia que llame a `PUT /mockserver/status` funciona con ambos
  ([Instalación](installation.md)).

## Pruebas que arrancan el servidor por sí mismas

`ClientAndServer`, la regla de JUnit 4, la extensión de JUnit 5, el listener `@MockServerTest` de Spring y el starter
de Spring Boot arrancan un servidor dentro de la JVM de la prueba mediante `mockserver-netty`, que es MockServer en
Java. Exclúyelo y añade el lanzador Java, un artefacto con las mismas clases que arranca en su lugar el binario de este
servidor; el código de las pruebas queda como está. [Ejecutar el servidor](running.md) tiene las
dependencias, cómo encuentra el lanzador el binario y los pocos métodos que no pueden funcionar a través de la frontera
de un proceso. Usa los artefactos normales, no los `-no-dependencies` con sombreado, que llevan dentro su propio
`mockserver-netty`.

El plugin de Maven, los WAR, `mockserver-node`, Homebrew y los lanzadores de servidor de los clientes de Node, Python,
Ruby, Go, .NET y Rust arrancan MockServer en Java y aquí no tienen equivalente.
[Lanzadores que no arrancan este servidor](running.md) indica el sustituto de
cada uno.

## Qué cambió en MockServer 9

MockServer 9.0.0 fue una versión mayor, y 9.1.0, 9.2.0 y 9.3.0 corrigieron más ajustes en el arranque. Este servidor se
comporta como 9.4.1, así que un proyecto que viene de MockServer 8 o anterior se encuentra cada cambio de abajo en
cualquiera de los dos servidores. Aquí está cada entrada `BREAKING` del
[registro de cambios](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md) de MockServer hasta
la 9.3.0, junto con los cambios no incompatibles que aun así alteran lo que hace una instalación sin tocar. Una sección
indica dónde este servidor hace otra cosa.

La mayoría afectan solo a quien usa la función que nombran. Cinco pueden afectar a un mock HTTP sencillo sin
configuración especial:

1. un `statusCode` fuera de 100–999 se rechaza, sin forma de desactivarlo;
2. un fallo inesperado dentro del servidor responde a una petición del plano de control con `500`, ya no `400`;
3. una verificación que coincidió demasiadas veces falla con una redacción nueva;
4. un `id` repetido en un archivo de inicialización conserva la última entrada, ya no la primera;
5. el registro conserva como máximo 50 entradas de «no coincide» por petición.

Una propiedad de las de abajo se fija como cualquier otra: una variable de entorno
(`MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR=false`), `-Dmockserver.templateFailureAsServerError=false` en la línea de
comandos o en un archivo de propiedades o, para una que pueda cambiar mientras el servidor funciona,
`PUT /mockserver/configuration` ([Configuración](configuration.md)).

### Quién tiene que actuar

| Cambio | Te afecta si | Haz esto |
| --- | --- | --- |
| [Una plantilla fallida responde 500](#una-plantilla-de-respuesta-o-de-reenvío-que-falla-responde-500-no-404) | usas plantillas de respuesta o de reenvío | espera `500` donde veías `404` o `502`, o fija `templateFailureAsServerError=false` |
| [50 entradas de no coincide](#como-máximo-50-entradas-de-no-coincide-por-petición) | tienes más de 50 expectativas y lees entradas de no coincide en `INFO` | fija `maxLoggedMatchFailures=-1` |
| [Las expectativas binarias responden en conexiones con proxy](#las-expectativas-binarias-responden-en-conexiones-con-proxy) | haces proxy de tráfico binario y tienes expectativas binarias en el mismo servidor | fija `matchBinaryExpectationsWhenProxying=false` para reenviar todo |
| [statusCode debe estar entre 100 y 999](#un-statuscode-fuera-de-100999-se-rechaza) | una expectativa o un archivo tiene `statusCode` `0` u otro valor fuera de rango | pon el estado que querías |
| [HTTP/3 necesita su puerto](#http3-y-dns-se-niegan-a-arrancar-sin-sus-puertos) | fijas `http3Port` | libera el puerto si lo ocupa otro proceso; aquí no hay nada que instalar |
| [DNS necesita su puerto](#http3-y-dns-se-niegan-a-arrancar-sin-sus-puertos) | fijas `dnsEnabled=true` con un `dnsPort` fijo | libera el puerto o deja `dnsPort=0` |
| [Los fallos internos responden 500](#un-fallo-interno-responde-500-no-400) | tu código lee cualquier `400` del plano de control como «mi entrada era incorrecta», o captura la `IllegalArgumentException` del cliente Java como comodín | trata `500` como un fallo del servidor; `400` sigue significando que se rechazó tu petición |
| [El mTLS del plano de control confía solo en su cadena](#el-mtls-del-plano-de-control-confía-solo-en-su-cadena-configurada) | usas `controlPlaneTLSMutualAuthenticationCAChain` con certificados firmados por la CA del propio servidor, o exiges mTLS en el plano de control sin cadena y con la CA incluida | pon la CA del servidor en la cadena, o dale al servidor su propia CA |
| [El mTLS nunca confía en la CA incluida](#el-mtls-nunca-confía-en-la-autoridad-de-certificación-incluida) (9.1.0) | usas `tlsMutualAuthenticationRequired` o `tlsMutualAuthenticationCertificateChain` mientras el servidor usa su CA por omisión | dale al servidor su propia CA, o indica la CA que firma tus certificados de cliente |
| [Una conexión upstream por cliente](#una-conexión-upstream-por-conexión-de-cliente) | haces proxy de un protocolo binario | quita `forwardBinaryRequestsWithoutWaitingForResponse`; comprueba que tu proxy upstream permite `CONNECT` a puertos distintos del 443 |
| [Un id repetido conserva la última entrada](#un-id-repetido-conserva-la-última-entrada) | un archivo de inicialización repite un `id` | quita las repeticiones, o pon al final la entrada que quieres |
| [Los fallos por exceso dicen «found»](#una-verificación-que-coincidió-demasiadas-veces-dice-found) | las pruebas comprueban el texto de un fallo de `never()`, `atMost`, `exactly` o `between` | actualiza la aserción |
| [La verificación del cuerpo de la respuesta aplica el comparador](#la-verificación-del-cuerpo-de-la-respuesta-aplica-su-comparador) | las verificaciones de respuesta usan un comparador de regex, JSON path, esquema, XPath, formulario, multipart, difuso, GraphQL, JSON-RPC, WASM o `allOf`, o `matchType` o `not` | corrige el comparador o el código: pasaba solo porque el comparador se ignoraba |
| [La verificación OpenAPI cuenta una operación](#la-verificación-openapi-cuenta-solo-la-operación-indicada) | verificas con `openAPI(...)` y un `operationId` | lo mismo |
| [Los recuentos de AsyncAPI van en `count`](#la-verificación-asyncapi-recibe-sus-recuentos-dentro-de-count) | envías `atLeast`, `atMost` o `exactly` en el nivel superior de `PUT /mockserver/asyncapi/verify` | muévelos a `count` |
| [Las entradas de registro escriben cada cuerpo una vez](#log_entries-escribe-cada-cuerpo-una-sola-vez) | lees un cuerpo de `message` o `arguments` de una entrada | lee `httpRequest` o `httpResponse` |
| [Spans de GenAI renombrados](#los-spans-de-trazas-genai-tienen-nuevos-nombres-de-operación) | trazas, paneles o alertas comparan `gen_ai.operation.name == "chat"` | compara también `generate_content` y `text_completion` |
| [Tipos de `llm` en Node](#mockserver-clientllm-no-tiene-exportación-por-defecto) | TypeScript importa `mockserver-client/llm` por defecto | usa una importación con nombre |
| [Mapa `exports` de Node](#los-paquetes-de-node-tienen-un-mapa-exports) | importas una ruta de `mockserver-client` o `mockserver-node` que el mapa no nombra | importa el paquete o una ruta de la lista |
| [Peticiones registradas de Node tipadas como peticiones](#las-peticiones-registradas-se-tipan-como-peticiones) | TypeScript tipa los resultados de `retrieveRecordedRequests` como `HttpResponse[]` | acota cada resultado a `HttpRequest` |
| [Enums de Rust no exhaustivos](#todo-enum-público-de-rust-es-non_exhaustive) | un `match` de Rust enumera todas las variantes de un enum del cliente | añade una rama `_ =>` |
| [Ruta de módulo de Go `/v9`](#los-módulos-de-go-pasaron-a-v9) | usas el cliente Go o el módulo Go de Testcontainers | cambia la ruta de importación |
| [Solo páginas de confianza](#solo-las-páginas-web-de-confianza-pueden-llamar-al-plano-de-control) (9.1.0) | una página de navegador en otro host, o un panel tras un proxy que reescribe `Host`, llama a la API; o fijaste `corsAllowOrigin` para eso | fija `controlPlaneCorsAllowOrigin` |
| [Ajustes de seguridad fijados al arrancar](#ajustes-fijados-al-arrancar) (9.2.0) | cambias `forwardProxyBlockPrivateNetworks`, rutas de archivos, la autenticación, la autorización o la auditoría del plano de control, `dashboardAnalyticsEndpoint`, `noProxyHosts` o los ajustes de fan-in del clúster mientras el servidor funciona | fíjalos antes de que arranque |
| [Un nuevo endpoint LLM descarta la clave](#un-nuevo-endpoint-llm-descarta-la-clave) (9.2.0) | cambias `llmBaseUrl` o `llmProvider` en ejecución y cuentas con la clave anterior | envía `llmApiKey` en la misma petición |
| [SASL de Kafka fijado al arrancar](#el-inicio-de-sesión-sasl-de-kafka-y-los-brokers-se-fijan-al-arrancar) (9.2.0) | envías `kafkaSecurity.saslJaasConfig`, o peticiones SASL que nombran otros brokers | fija `asyncKafkaSaslJaasConfig` y `asyncKafkaBootstrapServers` al arrancar |
| [Almacenes TLS de Kafka y MQTT fijados al arrancar](#los-almacenes-tls-de-kafka-y-mqtt-se-fijan-al-arrancar) (9.3.0) | envías `kafkaSecurity.ssl*` o `mqttSecurity.sslProperties`, o cambias `asyncMqttBrokerUrl` con un almacén MQTT fijado | fija las propiedades `asyncKafkaSsl*` y `asyncMqttSsl*` al arrancar |
| [Ajustes de clases de plantillas fijados al arrancar](#los-ajustes-de-clases-de-plantillas-se-fijan-al-arrancar) (9.3.0) | cambias `velocityDisallowClassLoading`, `javascriptAllowedClasses` o `javascriptDisallowedClasses` con el servidor en marcha | fíjalos antes de arrancar |
| [Grabar mediante retrieve requiere `MUTATE`](#grabar-mediante-retrieve-requiere-el-rol-mutate) (9.2.0) | con `controlPlaneAuthorizationEnabled`, un principal de solo lectura envía `forwardUnmatchedTo` | concédele `MUTATE` |
| [Los WAR aplican mTLS](#los-war-aplican-tls-mutuo) (9.2.0) | despliegas `mockserver-war` o `mockserver-proxy-war` | no es este servidor, que no es un WAR |

## Valores por omisión modificados y comprobaciones más estrictas

### Una plantilla de respuesta o de reenvío que falla responde 500, no 404

`templateFailureAsServerError` es `true` por omisión. Una plantilla que lanza una excepción, no se interpreta, agota el
tiempo o produce algo que no es una respuesta o una petición válida se responde con `500`, con la cabecera
`x-mockserver-template-error: true` y el error como cuerpo. MockServer 8 respondía `404`, o `502` para una plantilla de
reenvío. El error se registra en ambos casos.

<!-- example-setup
curl -s -X PUT "http://localhost:1080/mockserver/expectation" -d '{"httpRequest": {"path": "/inventory/broken"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": "#if("}}'
-->

```bash status=500
curl -i "http://localhost:1080/inventory/broken"
```

`templateFailureAsServerError=false` devuelve las respuestas antiguas ([Configuración](configuration.md)).

### Como máximo 50 entradas de «no coincide» por petición

En `INFO`, una petición comparada con más de 50 expectativas registra las primeras 50 entradas «request didn't match
expectation», y la entrada de la coincidencia más cercana indica cuántas omitió. Cada expectativa se sigue comparando:
cuál responde, la coincidencia más cercana, la pista de un `404` y la salida de explain no cambian. Solo es más corto lo
que muestran `retrieveLogMessages`, `LOG_ENTRIES` y el registro del panel. `maxLoggedMatchFailures=-1` registra cada
comparación.

### Las expectativas binarias responden en conexiones con proxy

En una conexión que el servidor pasa por proxy (reenvío de puertos, una cabecera del protocolo PROXY, proxy
transparente), MockServer 8 nunca consultaba las expectativas binarias. Con `matchBinaryExpectationsWhenProxying` en
`true` por omisión, un mensaje cuyos bytes coinciden con una expectativa binaria es respondido por ella y no se
reenvía; los demás mensajes se reenvían como antes. Para reenviarlo todo, fíjalo en `false`, al arrancar o mientras el
servidor funciona:

```bash
curl -i -X PUT "http://localhost:1080/mockserver/configuration" -d '{
  "matchBinaryExpectationsWhenProxying": false
}'
```

En una JVM de pruebas, `ConfigurationProperties.matchBinaryExpectationsWhenProxying(false)` fija la propiedad del
sistema, que el lanzador Java pasa al servidor junto con las demás propiedades `mockserver.*` de la JVM.

### Un statusCode fuera de 100–999 se rechaza

El panel de MockServer 8 convertía un código de estado en blanco en `0` y lo registraba, y el servidor entonces
respondía `HTTP/1.1 0`, que los clientes HTTP rechazan. Una expectativa cuyo `statusCode` queda fuera de 100–999 se
rechaza ahora con `400`, indicando el campo; cualquier código de tres dígitos, incluso `999`, se acepta:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": { "statusCode": 0 }
}'
```

Los archivos se tratan con más suavidad. Una expectativa no válida en un archivo de `initializationJsonPath`, o entre
las expectativas persistidas restauradas desde un almacén de blobs en la nube, se omite con un WARN que indica su
posición, su id y su ruta, y el resto del archivo se carga; MockServer 8 omitía el archivo entero. Con
`failOnInitializationError=true`, una entrada omitida sigue haciendo fallar el arranque. Un archivo de
`persistedExpectationsPath` que contenía una se copia a `<archivo>.invalid-entries-<marca de tiempo>.bak` antes de que
el servidor escriba sobre él por primera vez. Busca en tus archivos `"statusCode" : 0` y otros valores fuera de rango.

### HTTP/3 y DNS se niegan a arrancar sin sus puertos

**HTTP/3.** Con `http3Port` fijado, un servidor que no puede enlazar ese puerto UDP se niega a arrancar; MockServer 8
registraba una advertencia y servía solo HTTP/1.1 y HTTP/2. MockServer 9 también movió sus bibliotecas QUIC a un jar
opcional y, durante un tiempo, a una imagen opcional (etiquetas `-http3`, `image.variant=http3` en Helm); desde la
versión que corrigió [#2869](https://github.com/mock-server/mockserver-monorepo/issues/2869) su imagen estándar sirve
HTTP/3 y esas etiquetas son alias. Este servidor no tiene nada que activar: la imagen y el binario sirven HTTP/3
siempre que se fija `http3Port` ([Instalación](installation.md)). Sin `http3Port`, no cambia nada.

**DNS.** Con `dnsEnabled=true`, un servidor que no puede iniciar su listener DNS se niega a arrancar, donde MockServer 8
funcionaba sin DNS. Con `dnsPort` en su valor por omisión, `0`, el sistema operativo elige un puerto libre y esto rara
vez ocurre. Sí ocurre cuando varios servidores comparten un `dnsPort` fijo, como los forks de pruebas en paralelo que
leen un mismo archivo de propiedades: MockServer 8 dejaba que el primero sirviera DNS y los demás silenciosamente no;
ahora todos menos el primero fallan con:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=1053) but UDP port 1053 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false
```

Libera el puerto, elige otro, vuelve a `dnsPort=0` o fija `dnsEnabled=false`.

### Un fallo interno responde 500, no 400

Un fallo dentro del servidor mientras atendía una petición del plano de control se respondía con `400 Bad Request` y el
mensaje de la excepción, que se leía como un error de tu petición. Ahora se responde con
`500 Internal Server Error` y `unexpected error processing request, see the MockServer log for correlation id: <id>`, y
el registro guarda los detalles bajo ese id. Una petición que el servidor no puede aceptar (JSON ilegible, un
comparador que falla la validación, un parámetro no válido, una operación no admitida) sigue recibiendo `400` con lo
que está mal.

Cómo lo notifican los clientes:

| Cliente | Un `500` |
| --- | --- |
| Java | `ClientException`. `retrieveLogsByCorrelationId` y `retrieveActiveExpectations(requestDefinition, format)` lanzan ahora una excepción para todo estado desde 400, donde devolvían el cuerpo del error: `IllegalArgumentException` para `400`, `AuthenticationException` para `401`, `ClientException` para el resto ([Solución de problemas de coincidencia](troubleshooting-matching.md)) |
| PHP | `MockServerException`, donde antes era `InvalidRequestException` |
| Rust | `Error::UnexpectedStatus`, donde antes era `Error::InvalidRequest` |
| Node, Python, Ruby, Go, .NET | como antes |

### El mTLS del plano de control confía solo en su cadena configurada

Con mTLS en el plano de control y `controlPlaneTLSMutualAuthenticationCAChain` fijado, ambos lados confiaban antes en
la CA del propio servidor (`certificateAuthorityCertificate`, por omisión la incluida, cuya clave privada es pública)
además de la cadena. Ahora confían solo en la cadena:

- **El servidor** acepta únicamente los certificados de cliente que firma la cadena. Si la CA del propio servidor firma
  los tuyos, añádela a la cadena; si esa CA es la incluida, firma tus certificados de cliente con una CA propia. Con
  mTLS del plano de control exigido y sin cadena, un servidor que recurriría a la CA incluida se niega a arrancar: fija
  la cadena, o dale al servidor su propia CA con `certificateAuthorityCertificate` y `certificateAuthorityPrivateKey`.
- **El cliente Java** (`MockServerClient`, la regla y la extensión de JUnit, el listener de Spring) confía solo en la
  cadena para el certificado del servidor. Si la CA por omisión del servidor firma ese certificado, añade la CA a la
  cadena del cliente o el handshake falla. Donde el servidor lee la misma cadena (la regla y la extensión de JUnit, el
  listener de Spring, `ClientAndServer`), el servidor rechaza una cadena que contenga la CA incluida: dale en su lugar
  su propia CA y pon esa en la cadena.

Sin mTLS en el plano de control, no cambia nada ([Autenticación del plano de control](control-plane-auth.md),
[HTTPS y TLS](tls.md)).

### El mTLS nunca confía en la autoridad de certificación incluida

Con mTLS activado (`tlsMutualAuthenticationRequired=true`, o un `tlsMutualAuthenticationCertificateChain` fijado), el
servidor aceptaba antes los certificados de cliente que firmaba su propia CA. Por omisión esa es la CA incluida, cuya
clave privada es pública, así que cualquiera podía fabricar un certificado que el servidor aceptara. Ahora nunca se
confía en ella para certificados de cliente:

| Configuración | Ahora |
| --- | --- |
| mTLS activado, sin cadena, CA por omisión | el servidor se niega a arrancar; `PUT /mockserver/configuration` responde `400` indicando la solución |
| una cadena que contiene la CA incluida | igual |
| una cadena sin ella, CA por omisión | el servidor arranca y confía solo en la cadena, de modo que se rechaza un certificado firmado por la CA por omisión, como el que presenta `MockServerClient` por omisión |

Se arregla de una de tres formas: dale al servidor su propia CA (`certificateAuthorityCertificate`,
`certificateAuthorityPrivateKey`) y firma con ella los certificados de cliente; fija
`dynamicallyCreateCertificateAuthorityCertificate=true` para que el servidor cree la suya; o fija
`tlsMutualAuthenticationCertificateChain` con la CA que firma tus certificados de cliente. Solo para una prueba local
desechable, `tlsMutualAuthenticationAllowBundledCa=true`, que solo se puede fijar al arrancar, restablece la confianza
antigua, y el servidor registra una advertencia cada vez que la CA incluida pasa a ser de confianza: al arrancar, en un
cambio de configuración y en cada reconstrucción del contexto TLS ([HTTPS y TLS](tls.md)).

## Proxy de binarios

### Una conexión upstream por conexión de cliente

El proxy de un protocolo binario (no HTTP) abría una conexión upstream nueva por cada mensaje. Ahora una conexión de
cliente recibe una conexión upstream para toda su vida: todo lo que envía el cliente se escribe en ella, lo que el
upstream devuelva se retransmite según llega, y al cerrar la conexión del cliente se cierra la upstream. Un cliente
cuyo upstream nunca responde ya no se corta tras `maxFutureTimeout`.

A través de un proxy upstream, esa conexión es un túnel: SOCKS5 mediante `forwardSocksProxy`, o `CONNECT` mediante
`forwardHttpsProxy` o `forwardHttpProxy`, con `forwardProxyAuthenticationUsername` y
`forwardProxyAuthenticationPassword` cuando están fijados. MockServer 8 enviaba los bytes en bruto a `forwardHttpProxy`
como si fuera el destino. Muchos proxies rechazan `CONNECT` a puertos distintos del 443; enumera esos destinos en
`noProxyHosts`. Un `CONNECT` rechazado cierra la conexión del cliente con una advertencia que nombra el proxy, el ajuste
y el estado.

Un cliente que pasa a TLS a mitad de camino, como PostgreSQL con `sslmode=require`, ve su conexión upstream actualizada
sobre la misma conexión, de modo que una base de datos así pasa por el proxy de extremo a extremo. El channel binding de
SCRAM necesita `channelBinding=disable` en el cliente, o que el servidor tenga el propio certificado de la base de
datos.

`forwardBinaryRequestsWithoutWaitingForResponse` ha desaparecido, y nada devuelve el reenvío por mensaje. Un valor que
siga fijado se ignora con una advertencia al arrancar:

```text
MockServer configuration environment variable [MOCKSERVER_FORWARD_BINARY_REQUESTS_WITHOUT_WAITING_FOR_RESPONSE] was removed in 9.0.0 and is ignored: a proxied binary connection is always relayed
```

En código Java, quita las llamadas a los métodos `forwardBinaryRequestsWithoutWaitingForResponse` de
`ConfigurationProperties` y `Configuration`, a las dos sobrecargas de `NettyHttpClient.sendRequest(BinaryMessage, ...)`
y las referencias a `MockServerBinaryClientCodec` y a su codificador y decodificador. Véase también
[Las expectativas binarias responden en conexiones con proxy](#las-expectativas-binarias-responden-en-conexiones-con-proxy).

## Archivos de inicialización

### Un id repetido conserva la última entrada

Cargar un archivo de `initializationJsonPath`, al arrancar o en una recarga con `--watch`, conservaba la primera
expectativa de cada `id` repetido e ignoraba las posteriores, aunque `PUT /mockserver/expectation`, que hace upsert de
cada entrada por turno, conservaba siempre la última. Ahora cargar un archivo también conserva la última, en el lugar
de la primera, como haría una actualización en el sitio; un archivo cargado después sigue reemplazando la expectativa de
un archivo anterior con el mismo id.

`mock-server lint`, y el WARN que se registra al cargar un archivo, notifican cada entrada reemplazada como
`DUPLICATE_ID`, indicando si la reemplazó una entrada posterior del mismo archivo o un archivo posterior:

```text
expectations.json [0] any method /dup
  WARNING DUPLICATE_ID: is replaced by a later entry in the same file with the same id (any method /dup); loading a file keeps only the last entry for each id
  see expectations.json [1] any method /dup
checked 1 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

Un archivo que dependía de que se sirviera su primera entrada necesita ids únicos, o esa entrada movida al final. Las
entradas no válidas de los mismos archivos se omiten en lugar de ser fatales ([Un statusCode fuera de 100–999 se
rechaza](#un-statuscode-fuera-de-100999-se-rechaza)).

## Verificación y registros

### Una verificación que coincidió demasiadas veces dice «found»

Cuando se supera el límite superior de una verificación (`never()`, `exactly(n)`, `atMost(n)`, `between(m, n)`,
`verifyZeroInteractions()`), el fallo dice:

```text
Request found 1 time but should have been found at most 0 times, expected:<...> but was:<...>
```

MockServer 8 empezaba un mensaje así con `Request not found`, como hace con demasiadas pocas coincidencias. Una
verificación de respuesta dice igualmente `Response found ...`. Los fallos por demasiado pocas coincidencias siguen
empezando con `Request not found` o `Response not found`.

<!-- example-setup
curl -s "http://localhost:1080/inventory/over-count"
-->

```bash status=406
curl -i -X PUT "http://localhost:1080/mockserver/verify" -d '{
  "httpRequest": { "path": "/inventory/over-count" },
  "times": { "atMost": 0 }
}'
```

Actualiza las aserciones sobre el texto exacto, o aserta sobre «found» y los recuentos.

### La verificación del cuerpo de la respuesta aplica su comparador

Una verificación de respuesta por cuerpo (`httpResponse` en `PUT /mockserver/verify`, `httpResponses` en
`verifySequence`, o `verify(..., response()..., ...)`) con un comparador de regex, JSON path, esquema JSON, XPath,
esquema XML, formulario, multipart, difuso, GraphQL, JSON-RPC, WASM o `allOf`, o con `matchType` o `not`, aplica ahora
el comparador. MockServer 8 lo ignoraba, y pasaba siempre que alguna respuesta registrada tuviera un cuerpo de objeto
JSON. Una verificación que empieza a fallar pasaba por accidente: corrige el comparador o el código. En Java, estos
comparadores van en `response().withBodyMatching(...)`.

### La verificación OpenAPI cuenta solo la operación indicada

`verify` con `specUrlOrPayload` y un `operationId` ignoraba la especificación y contaba todas las peticiones
registradas, de modo que podía pasar cuando no debía. Ahora cuenta solo las peticiones de esa operación.
`verifySequence` no estaba afectado.

### La verificación AsyncAPI recibe sus recuentos dentro de count

`PUT /mockserver/asyncapi/verify` (el `verifyAsyncMessage` del cliente Java) responde `400` ante `atLeast`, `atMost` o
`exactly` en el nivel superior, o ante cualquier campo que no conoce, donde antes comprobaba que hubiera al menos un
mensaje:

```bash status=400
curl -i -X PUT "http://localhost:1080/mockserver/asyncapi/verify" -d '{ "channel": "orders", "atMost": 0 }'
```

Pon los recuentos en `count`:

```json
{ "channel": "orders", "count": { "atMost": 0 } }
```

### LOG_ENTRIES escribe cada cuerpo una sola vez

Una entrada recuperada con `format=LOG_ENTRIES` escribía su petición tres veces: en `httpRequest`, en `arguments` y en
el `message` renderizado. Ahora la petición y la respuesta completas aparecen solo en `httpRequest` (o `httpRequests`) y
en `httpResponse`. Donde `arguments` y `message` se refieren a esa misma petición o respuesta, muestran su método y
ruta (`"POST /orders"`) o su estado (`"201"`), como los escribe `compactLogFormat` en la consola; un argumento que es
una petición distinta, como aquella con la que se comparó, se sigue escribiendo completo. Las herramientas MCP
`retrieve_logs` y `raw_retrieve` hacen lo mismo. Lee los cuerpos de `httpRequest` y `httpResponse`.

### Los spans de trazas GenAI tienen nuevos nombres de operación

Siguiendo las convenciones GenAI de OpenTelemetry, los spans que no son completados de chat ya no se llaman todos
`chat`: las llamadas a Gemini son `generate_content`; los completados heredados, de relleno intermedio (fill-in-the-middle)
y de `/api/generate` de Ollama, y las llamadas `InvokeModel` de Bedrock reenviadas a modelos de cadena de prompt, son
`text_completion`. Los spans de embeddings y de rerank son `embeddings <model>` y `rerank <model>`. Las métricas de
tokens y de coste se etiquetan por proveedor y modelo y no cambian. Una consulta, un panel o una alerta que seleccione
por `gen_ai.operation.name == "chat"` o por un prefijo `chat`, o que elija por nombre los spans de embeddings y de
rerank, necesita los nombres nuevos ([Observabilidad](observability.md)).

## Clientes

**Java.** Además de la [cadena de mTLS del plano de control](#el-mtls-del-plano-de-control-confía-solo-en-su-cadena-configurada),
las [APIs de reenvío binario eliminadas](#una-conexión-upstream-por-conexión-de-cliente), el
[`500` para los fallos internos](#un-fallo-interno-responde-500-no-400), los
[recuentos de AsyncAPI](#la-verificación-asyncapi-recibe-sus-recuentos-dentro-de-count) y la
[redacción del exceso de coincidencias](#una-verificación-que-coincidió-demasiadas-veces-dice-found), todo lo anterior:
`NottableString.withStyle`, `withSchemaType` y `Parameter.withStyle` devuelven una instancia nueva en lugar de cambiar
`this`, así que usa el valor devuelto.

### mockserver-client/llm no tiene exportación por defecto

Los tipos de la importación profunda `mockserver-client/llm` del cliente Node describen un objeto simple de
exportaciones con nombre, como siempre fue el JavaScript. Todo lo que se importa del propio `mockserver-client`
comprueba los tipos igual que antes.

- Una importación por defecto sin `esModuleInterop` ni `allowSyntheticDefaultImports` ya no compila: usa
  `import llm = require('mockserver-client/llm')`, `import * as llm from 'mockserver-client/llm'`,
  `import { llm } from 'mockserver-client'`, o activa `esModuleInterop`.
- Leer el `.default` del módulo es un error de compilación: quítalo.
- Las importaciones con nombre, `import * as` y `require` en JavaScript con comprobación de tipos funcionan.
- Un valor propio con el nombre de un tipo de builder importado (`Provider`, `Role`, o uno de los diez builders) es el
  error `TS2440` en lugar de ocultarlo en silencio: usa el valor importado, o renombra la importación
  (`import { Provider as ProviderName }`).
- Una ampliación (augmentation) de `mockserver-client/llm` sigue compilando pero alcanza menos: los miembros añadidos a
  una interfaz de builder o a `Llm` no se ven en las factorías, los builders ni el objeto que exporta esa ruta. Amplía
  `mockserver-client` o el nuevo `mockserver-client/llmTypes`, donde ahora viven los tipos de los builders;
  `TurnBuilder` se declara junto con los demás constructores de builders.

### Los paquetes de Node tienen un mapa exports

`mockserver-client` y `mockserver-node` declaran un mapa `exports`, así que requerir una ruta que no nombra (un archivo
`.d.ts`, cualquier cosa bajo `test/`, el `tasks/mockServer.js` del lanzador) falla con `ERR_PACKAGE_PATH_NOT_EXPORTED`.
A cambio, un módulo ES puede importar una ruta profunda como `mockserver-client/llm` sin `.js`, lo que antes fallaba con
`ERR_MODULE_NOT_FOUND`.

El mapa del cliente nombra el paquete y cada módulo, con y sin `.js`: `index`, `llm`, `setupMockServer`,
`mockServerClient`, `mcpMockBuilder`, `a2aMockBuilder`, `sendRequest`, `webSocketClient`, y los `llmTypes` y
`mockServer` solo de tipos. El del lanzador nombra `index`, `downloadJar` y `downloadBinary`. Ambos nombran
`package.json`: resuelve `<paquete>/package.json` cuando necesites un archivo por su lugar en disco.

### Las peticiones registradas se tipan como peticiones

`retrieveRecordedRequests` y `retrieveRecordedRequestsById` estaban tipadas como `Promise<HttpResponse[]>` aunque
devuelven peticiones, de modo que leer `path` requería un cast. Ahora son `Promise<RequestDefinition[]>`, ya que un
filtro DNS o binario devuelve consultas DNS o mensajes binarios. El código que declara `HttpResponse[]`, o lee
`.headers`, `.body` o `.cookies` directamente, acota primero cada resultado:

```typescript
if ('path' in request) {
  console.log(request.headers);
}
```

### Todo enum público de Rust es non_exhaustive

Un `match` que enumera todas las variantes de un enum público del crate de Rust ya no compila; añade una rama comodín:

```rust
match metric {
    LoadThresholdMetric::CheckFailureRate => ...,
    _ => ...,
}
```

`LoadThresholdMetric` gana `CheckFailureRate`, lo que el servidor envía para un umbral `CHECK_FAILURE_RATE`. Los enums
que envía el servidor (`ResponseMode`, `BinaryUpstream`, `CrossProtocolTrigger` y los enums `Load*`) ganan `Unknown`:
un valor que envía un servidor más nuevo se lee como `Unknown` en lugar de hacer fallar toda la respuesta. `Unknown` no
se puede devolver; serializarlo, o enviar una expectativa o un escenario de carga que lo contenga, es un error y nada
llega al servidor. `upsert_raw` devuelve el JSON del servidor sin cambios.

El código que construye `Delay` o `HttpTemplate` como literal de struct, en lugar de con los constructores y builders,
necesita los campos añadidos: `distribution`, `template` y `template_type` en `Delay`; `delay`, `primary`,
`response_override` y `response_modifier` en `HttpTemplate`.

### Los módulos de Go pasaron a /v9

Siguiendo la regla de Go para las versiones mayores, la ruta del módulo del cliente Go y la del módulo Go de
Testcontainers terminan en `/v9` desde 9.0.0. Cambia las importaciones y descarga la nueva versión mayor:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9
```

### Sustituciones de reenvío en Python

En `HttpOverrideForwardedRequest`, `http_request` y `http_response` son alias obsoletos de `request_override` y
`response_override`; antes lanzaban `TypeError`. Usa los nombres nuevos.

## El plano de control en un navegador y los ajustes fijados al arrancar

MockServer 9.1.0 y 9.2.0 cerraron vías por las que una página web, o cualquiera con permiso para cambiar la
configuración, podía debilitar un servidor en funcionamiento.

### Solo las páginas web de confianza pueden llamar al plano de control

Desde MockServer 7.0.0 hasta 9.0.0, el plano de control (cada ruta `/mockserver/...`), el registro en vivo del panel y
el WebSocket de callbacks respondían a cualquier página web, de modo que cualquier sitio abierto en tu navegador podía
leer el tráfico registrado de un servidor en tu máquina, o cambiarlo. Ahora `controlPlaneCorsAllowOrigin` decide a qué
páginas responden. Vacío, que es el valor por omisión, responden a:

- las páginas en `localhost`, `127.0.0.1` o `[::1]`, en cualquier puerto, por HTTP o HTTPS;
- las páginas que sirve el propio servidor, como el panel, en el mismo host y puerto, cuando llegas al servidor por
  `localhost`, una dirección IP, un nombre de una sola palabra como un servicio de Compose (`inventory`), un nombre de
  servicio de Kubernetes que termina en `.svc` o `.svc.cluster.local`, o un nombre que termina en `.internal`
  (`host.docker.internal`, el nombre interno de una instancia de EC2).

```mermaid
flowchart TD
    accTitle: Qué páginas web pueden llamar al plano de control
    R[Petición del navegador con una cabecera Origin] --> L{¿Origin en localhost, 127.0.0.1 o ::1?}
    L -->|sí| OK[Respondida]
    L -->|no| S{¿La sirve el propio servidor en un nombre seguro?}
    S -->|sí| OK
    S -->|no| A{¿Figura en controlPlaneCorsAllowOrigin, o su nombre termina en controlPlaneTrustedHostSuffixes?}
    A -->|sí| OK
    A -->|no| F[403 Forbidden]
```

Los nombres están limitados para frenar el DNS rebinding, en el que un sitio hostil apunta su propio nombre al servidor
para que su página parezca una de las que sirvió el servidor: una página en `http://evil.example.com:1080` enviada con
`Host: evil.example.com:1080` se rechaza. Una página que el servidor sirve bajo cualquier otro nombre, como
`https://mocks.example.com`, solo es de confianza cuando su origen está en `controlPlaneCorsAllowOrigin` o su nombre
termina en un sufijo enumerado en `controlPlaneTrustedHostSuffixes` (`corp.example`, para un clúster con dominio
propio), incluso cuando `controlPlaneCorsAllowOrigin` enumera otros orígenes. Enumera solo nombres que el DNS público no
pueda resolver, o activa la autenticación del plano de control; quien controle tus resoluciones de nombres (una red
Wi-Fi hostil, un host que suplanta en la red, el DNS del clúster) aún puede reasignar cualquier nombre salvo una
dirección IP o `localhost`.

Cualquier otra página se rechaza con `403`, sea cual sea el método, antes de que se atienda la petición o de que una
expectativa pueda responderla; también `Origin: null`, de un marco aislado o de un archivo local. Esto cubre cada ruta
`/mockserver/...`, una ruta heredada como `/reset` o `/expectation` con un método que la API sirve ahí, la ruta de
liveness y los WebSockets del panel y de callbacks. Su preflight no recibe cabeceras CORS. Los clientes que no son
navegadores, `curl` y las bibliotecas cliente, no envían `Origin` y no se ven afectados:

```bash status=403
curl -i -X PUT "http://localhost:1080/mockserver/status" -H 'Origin: http://evil.example.com'
```

`controlPlaneCorsAllowOrigin` y `controlPlaneTrustedHostSuffixes` se leen solo al arrancar;
`PUT /mockserver/configuration` los ignora con una advertencia. Fija el origen, o una lista separada por comas:

```sh
-Dmockserver.controlPlaneCorsAllowOrigin=https://app.example.com
# or, in Docker
-e MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN=https://app.example.com
```

Lo necesita quien tiene una página en otro host que llama a la API (un front end en `https://app.example.com`, una
prueba de navegador servida desde un host de CI); quien abre el panel en otro host, a través de un proxy o ingress que
reescribe `Host`, o en un nombre con puntos que no es `.svc`, `.svc.cluster.local` ni `.internal`; quien fijó
`corsAllowOrigin` para que una página pudiera llamar a la API; y quien ejecuta un cliente Java anterior a 9.1.0 tras un
proxy que reescribe `Host`, ya que esos clientes envían un `Origin` construido con la dirección a la que se conectan en
sus WebSockets de callbacks y de breakpoints (actualiza el cliente, o enumera esa dirección, como
`http://mocks-proxy:1080`).

`corsAllowOrigin` ya no se aplica al plano de control. Ese y `enableCORSForAllResponses` siguen aplicándose a las
respuestas simuladas y a las que pasan por el proxy, con estas diferencias:

- un preflight para una petición que sirve el plano de control (una ruta heredada como `/reset` o `/graphql` cuenta
  solo con un método que la API sirve ahí, `PUT` en la mayoría) se responde según `controlPlaneCorsAllowOrigin`, no por
  una expectativa `OPTIONS` ni por `corsAllowOrigin`;
- una expectativa `respondBeforeBody` ya no responde a una petición que sirve el plano de control;
- una petición de navegador desde una página que `controlPlaneCorsAllowOrigin` no permite recibe `403` incluso donde un
  mock habría respondido, en: `GET` o `DELETE` sobre `/loadScenario/start` o `/loadScenario/stop`; `PUT /pact`; `GET` o
  `DELETE` sobre una ruta más profunda bajo `/loadScenario/<name>/` que no sea `GET /loadScenario/<name>/report`;
  `GET`, `PUT` o `DELETE` bajo `/chaosExperiment/profiles/<name>/`; `POST` bajo `/chaosExperiment/apply/<name>/`; y
  cualquier método sobre una ruta `/mockserver` o `/_mockserver_` que no sea una ruta definida;
- un preflight sin coincidencia para otro método sobre una ruta heredada, como `POST /graphql` a una API GraphQL
  simulada, permite solo el método solicitado en `Access-Control-Allow-Methods`;
- los preflights de rutas simuladas ya no llevan una cabecera `deprecated` suelta.

La misma versión hace que el WebSocket de callbacks exija autenticación del plano de control cuando está activada, como
ya hacía el del panel. Los clientes Java, Node, Python, Go, Rust y .NET desde 9.1.0 envían en él su token bearer, y su
certificado de cliente con mTLS, así que actualízalos junto con el servidor. Un navegador no puede enviar un token, así
que la compilación para navegador del cliente Node y el panel necesitan mTLS para callbacks y breakpoints cuando la
autenticación JWT u OIDC está activada. Una segunda conexión que registra un id de cliente ya en uso toma el relevo de
inmediato si procede del mismo llamante autenticado, y de cualquier otro solo cuando la conexión antigua ha dejado de
responder a los pings durante 2 segundos; mientras responde, el recién llegado recibe `403` (otro llamante) o `409`
([CORS](cors.md)).

### Ajustes fijados al arrancar

Hasta MockServer 9.1.0, `PUT /mockserver/configuration` (o el `updateConfiguration` de un cliente) podía cambiarlos en
un servidor en funcionamiento, de modo que cualquiera con permiso para cambiar la configuración podía debilitarlo. En
9.2.0 se leen solo al arrancar. Un `PUT` que fija un valor distinto sigue respondiéndose, pero el valor se ignora, se
registra una advertencia (que nunca muestra un secreto) y `GET /mockserver/configuration` informa del valor vigente; un
`PUT` que envía el valor ya vigente, como uno que devuelve la configuración entera, no registra nada. Fíjalos antes de
que arranque el servidor, como variables de entorno o propiedades `-Dmockserver.`:

| Ajustes | Qué podía hacer un cambio en ejecución |
| --- | --- |
| `forwardProxyBlockPrivateNetworks` (como `forwardProxyAllowedHosts` y `forwardProxyDeniedHosts` ya) | desactivar el bloqueo que mantiene los reenvíos, el proxy, las repeticiones y los webhooks lejos de las direcciones de loopback, privadas y de metadatos de la nube |
| `auditLogFile`, `persistedExpectationsPath`, `persistedRecordedExpectationsPath`, `persistedRecordedRequestsPath`, `memoryUsageCsvDirectory`, `directoryToSaveDynamicSSLCertificate` y `grpcProtocPath` (el `protoc` que ejecuta) | enviar el registro de auditoría, o los certificados generados y sus claves privadas, a otro sitio; apuntar una importación `format=recording` a otro archivo. La mayoría ya se leía al arrancar, así que en ellos solo cambia el valor informado |
| mTLS del plano de control (`controlPlaneTLSMutualAuthenticationRequired`, `controlPlaneTLSMutualAuthenticationCAChain`), JWT (`controlPlaneJWTAuthenticationRequired`, `…JWKSource`, `…ExpectedAudience`, `…MatchingClaims`, `…RequiredClaims`), OIDC (`controlPlaneOidcAuthenticationRequired`, `controlPlaneOidcIssuer`, `…JwksUri`, `…Audience`, `…RequiredScopes`, `…ScopeClaim`), `controlPlaneAuthorizationEnabled`, `controlPlaneScopeMapping`, `controlPlaneAuditEnabled`, `dashboardAnalyticsEndpoint` (como `controlPlaneBasicAuthentication*` ya) | desactivar la autenticación, confiar en otra clave o proveedor de identidad, conceder un rol, dejar de auditar antes de hacer cambios, o enviar a otro sitio los eventos de cada usuario del panel. La vista Audit Trail del panel muestra si la auditoría está activada en lugar de conmutarla; `controlPlaneAuditReads` y `controlPlaneAuditMaxEntries` siguen cambiando en ejecución |
| `noProxyHosts` | enrutar el tráfico reenviado esquivando un proxy upstream en el que confías para el registro o las comprobaciones de pérdida de datos |
| `clusterVerifyFanInPeers`, `clusterFanInPeerAuthToken` | añadir un host propio a los pares de fan-in y recoger el token, que puede escribir en todos los nodos |

Por ejemplo:

```sh
-e MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS=true
-e MOCKSERVER_AUDIT_LOG_FILE=/var/log/mock-server/audit.ndjson
-e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true
-e MOCKSERVER_NO_PROXY_HOSTS="*.internal.corp,localhost"
-e MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS=http://mocks-1:1080,http://mocks-2:1080
```

### Un nuevo endpoint LLM descarta la clave

`llmBaseUrl` aún puede cambiar en ejecución, pero hasta 9.1.0 la clave fijada antes pasaba entonces al nuevo endpoint,
de modo que cualquiera con permiso para cambiar la configuración podía recogerla con un servidor propio. Un `PUT` que
cambia adónde envía las peticiones el backend LLM por omisión (otro `llmBaseUrl`, u otro `llmProvider` mientras
`llmBaseUrl` está vacío) sin `llmApiKey` borra la clave y registra una advertencia; el `***REDACTED***` que devuelve un
`GET` no cuenta como clave. En `llmBackendsConfig`, un backend cuyo `baseUrl` o `provider` cambia mientras su clave
sigue enmascarada no se aplica. Envía ambos juntos:

```sh
curl -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"llmBaseUrl": "https://gateway.example.com", "llmApiKey": "sk-..."}'
```

### El inicio de sesión SASL de Kafka y los brokers se fijan al arrancar

Hasta 9.1.0, `PUT /mockserver/asyncapi` podía llevar su propio inicio de sesión SASL en
`brokerConfig.kafkaSecurity.saslJaasConfig`. Una configuración JAAS nombra una clase Java que debe cargar el cliente de
Kafka, así que cualquiera que pudiera llegar a la API elegía código que se ejecutaba en el servidor. Ese campo, y
cualquier campo de `kafkaSecurity` que el servidor no conozca, se rechaza con `400`; el inicio de sesión es
`asyncKafkaSaslJaasConfig`, fijado al arrancar, y `PUT /mockserver/configuration` lo ignora con una advertencia.

Como el servidor guarda el inicio de sesión, este va solo a los brokers que tú elegiste: una petición `SASL_PLAINTEXT`
o `SASL_SSL` omite `kafkaBootstrapServers` o nombra los mismos brokers que `asyncKafkaBootstrapServers`, en cualquier
orden; en caso contrario, o cuando `asyncKafkaBootstrapServers` no está fijado, recibe `400` y no se envía nada.
`asyncKafkaBootstrapServers` también es solo de arranque. Las peticiones `PLAINTEXT` y `SSL` aún pueden nombrar
cualquier broker. Fija ambos antes de que arranque el servidor, y mantén `securityProtocol` y `saslMechanism` en la
petición:

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9093 \
-e MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="user" password="pass";'
```

### Los almacenes TLS de Kafka y MQTT se fijan al arrancar

Hasta 9.2.0, `PUT /mockserver/asyncapi` podía nombrar el almacén de claves y el de confianza de los clientes de Kafka y
MQTT (`kafkaSecurity.sslKeystoreLocation` y similares, `mqttSecurity.sslProperties`), de modo que quien alcanzara la API
hacía que el servidor leyera cualquier archivo en formato keystore que pueda leer. Ahora esos campos se rechazan con
`400`; los almacenes son las propiedades `asyncKafkaSsl*` y `asyncMqttSsl*`, fijadas al arrancar
([Kafka](configuration.md), [MQTT](configuration.md)), y `PUT /mockserver/configuration` las ignora con una advertencia.

Como el servidor guarda el certificado, este va solo a los brokers que elegiste: con un almacén fijado, una petición
Kafka `SSL` omite `kafkaBootstrapServers` o nombra los mismos brokers que `asyncKafkaBootstrapServers`, y una petición
MQTT cuya URL no es `tcp://` ni `ws://` omite `mqttBrokerUrl` o repite `asyncMqttBrokerUrl`, que queda fijado también al
arrancar; si no, recibe `400`. Las peticiones que no usan almacenes no cambian.

```sh
-e MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS=broker:9094 \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION=/certs/kafka-trust.jks \
-e MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD=changeit
```

### Los ajustes de clases de plantillas se fijan al arrancar

En 9.2.0, `velocityDisallowClassLoading`, `javascriptAllowedClasses` y `javascriptDisallowedClasses` aún podían cambiarse con `PUT /mockserver/configuration` (o el `updateConfiguration` de un cliente) salvo que `forwardCredentialHeadersByHost` estuviera fijado. En 9.3.0 se leen siempre solo al arrancar: un `PUT` que fija otro valor recibe respuesta, pero el valor se ignora, se registra una advertencia y `GET /mockserver/configuration` informa del valor vigente. Fíjalos como variables de entorno o propiedades `-Dmockserver.`; un valor de arranque funciona como antes.

```sh
-e MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES=java.lang.Runtime
```

### Grabar mediante retrieve requiere el rol MUTATE

`retrieve?type=RECORDED_EXPECTATIONS&forwardUnmatchedTo=<upstream>` cambia adónde se reenvían las peticiones sin
coincidencia, pero la autorización lo contaba como una lectura. Con `controlPlaneAuthorizationEnabled`, un principal con
solo `READ` recibe `403` cuando envía `forwardUnmatchedTo`, igual que con `extractBodiesLargerThan`; necesita `MUTATE`.
Sin el parámetro, o sin autorización del plano de control, no cambia nada ([Autenticación del plano de
control](control-plane-auth.md)).

### Los WAR aplican TLS mutuo

Los WAR de MockServer (`mockserver-war`, `mockserver-proxy-war`) ignoraban `tlsMutualAuthenticationRequired`, y ahora
responden `426 Upgrade Required` por HTTP simple y `401` por HTTPS sin un certificado de cliente que el contenedor de
servlets haya verificado. Este servidor no es un WAR ([Ejecutar el servidor](running.md)); en su propio
listener el ajuste se aplica como dice
[El mTLS nunca confía en la autoridad de certificación incluida](#el-mtls-nunca-confía-en-la-autoridad-de-certificación-incluida).

## Cambios menos visibles que conviene revisar

Ninguno está marcado como `BREAKING`, pero cada uno cambia lo que hace una instalación sin tocar.

### La disposición de la imagen y la memoria

- **Sin jar.** Las imágenes de MockServer dividen su jar en `/mockserver.jar` y `/mockserver-deps.jar`, lo que importa
  si sobrescribes `ENTRYPOINT` o copias el jar fuera. Esta imagen no contiene ningún jar: su punto de entrada es el
  binario estático `/mock-server`, que toma los mismos argumentos ([Instalación](installation.md)),
  y copiado fuera funciona por sí solo ([Instalación](installation.md)).
- **Límite de heap menor, valores de registro distintos por omisión.** Las imágenes de MockServer limitan el heap al 45 %
  del límite de memoria del contenedor, frente al 75 % anterior, con 512 MiB como límite mínimo admitido (768 MiB para
  `-clustered`). `maxLogEntries` toma su valor por omisión del heap por debajo de su tope de 250 000, así que su valor
  por omisión cambió: menor en contenedores pequeños, mayor en los grandes. Este servidor no tiene heap; calcula los
  mismos valores por omisión a partir del límite del contenedor, y su memoria crece con las entradas que conserva. Fija
  `MOCKSERVER_MAX_LOG_ENTRIES` a lo que permita el límite ([Operaciones](operations.md)).

| Límite de memoria del contenedor | `maxLogEntries` por omisión en MockServer 8 | Por omisión en 9.x |
| --- | --- | --- |
| 512 MiB | unas 45 000 como máximo, menos el heap en uso al arrancar | 27 136 |
| 1 GiB | unas 92 500 como máximo, menos el heap en uso al arrancar | 56 576 |
| 2 GiB | 100 000 (tope fijo) | 115 456 |
| 4 GiB | 100 000 (tope fijo) | 233 472 |

- **El registro de eventos también está acotado por tamaño.** `maxEventLogSizeInBytes` toma por omisión una vigésima
  parte del presupuesto de heap (una doceava parte en `DEBUG` y `TRACE`); `0` acota solo por número. Un valor que
  fijaste antes ahora se aplica, y puede conservar menos entradas. Este servidor lo deriva, como los demás valores por
  omisión basados en el heap, del heap que tendría la imagen de MockServer en el mismo contenedor.
- **ZGC.** Las imágenes de MockServer pasaron de G1 a ZGC mediante `JAVA_TOOL_OPTIONS` (`app.jvmOptions` en Helm). Este
  servidor no tiene JVM ni recolector de basura; una opción de recolector ahí se informa al arrancar y no hace nada
  ([Configuración](configuration.md)). Las imágenes estándar usan Java 26 o posterior, donde `-XX:+ZGenerational` es una opción desconocida y la JVM no arranca: quítala de `app.jvmOptions` (este servidor la ignora con el mismo aviso que cualquier otra opción de JVM).

### Comportamiento de red

- **Un nombre de servicio en `Host` recibe `502`.** Con `forwardProxyBlockPrivateNetworks` activado, una petición sin
  coincidencia cuyo `Host` nombra al servidor con un nombre que este no toma como propio (un nombre de servicio de
  Compose o Kubernetes) recibe `502 Bad Gateway`, no `404`, porque el nombre se resuelve a una dirección privada. Añade
  el nombre a `noProxyHosts`, o fija `attemptToProxyIfNoMatchingExpectation=false` si el servidor no es un proxy.
- **`localBoundIP` enlaza también los puertos UDP.** Los puertos de DNS y de HTTP/3 escuchan ahora solo en esa
  dirección, donde escuchaban en todas. Envía las consultas DNS y las peticiones HTTP/3 a ella, o deja `localBoundIP`
  sin fijar.
- **Límites de tamaño en las peticiones HTTP/1.1.** `maxInitialLineLength` (64 KB) y `maxHeaderSize` (256 KB) eran
  ilimitados. Una línea de petición más larga recibe `414`, unas cabeceras mayores `431`, y cualquier otra petición
  ilegible (una cabecera no válida, un tamaño de chunk incorrecto) `400`, y la conexión se cierra; MockServer 8
  registraba un `ERROR` y respondía con lo que había leído. Fija cualquiera de los dos a `2147483647` para levantar el
  límite.

```bash status=414
curl -i "http://localhost:1080/$(printf '%070000d' 0)"
```

- **Las conexiones inactivas y estancadas se cierran.** Una conexión de cliente inactiva se cierra a los 5 minutos
  (`inboundConnectionIdleTimeoutMillis`, `0` para nunca). Una respuesta que nadie lee durante 1 minuto se termina como
  incompleta (`responseWriteStallTimeoutMillis`, `0` para desactivarlo): una conexión HTTP/1.1 o un túnel se cierra, un
  flujo HTTP/2 o HTTP/3 se reinicia mientras los demás siguen.
- **Control de flujo de HTTP/2.** Un cliente cuyo cambio de `SETTINGS_INITIAL_WINDOW_SIZE` desbordaría la ventana de un
  flujo ve cerrada toda su conexión con `FLOW_CONTROL_ERROR` (RFC 9113), no solo reiniciado el flujo, tras la
  actualización de MockServer a Netty 4.2.19. Este servidor hace lo mismo.
- **Partes multipart con un tipo inverosímil.** Tras la misma actualización, MockServer lee una parte de archivo
  declarada como `Content-Type: text` como `application/octet-stream`, de modo que un comparador `partContentTypes`
  para ella nombra `application/octet-stream`. Este servidor hace lo mismo.

### Pruebas, registros e importaciones

- **La regla y la extensión de JUnit usan por omisión el modo de desarrollo**: 1000 entradas de registro y 1000
  expectativas, no derivadas del heap. Sube los topes, o fija `mockserver.devMode=false`, para un historial más
  profundo. El lanzador pasa `mockserver.devMode` como las demás propiedades `mockserver.*`; fuera de una JVM, el `--dev`
  del binario fija los mismos topes.
- **Los ids de importación siguen a la petición.** Las importaciones de HAR y Postman (no las de OpenAPI) derivan el
  `id` de una expectativa de la petición con la que coincide (`har-2b8b3c539704`), no de su posición (`har-0`).
  Reimportar un mismo archivo siempre actualizó sus propias expectativas; ahora un archivo distinto ya no sobrescribe
  las de otro en las mismas posiciones. Antes de reimportar un archivo importado por primera vez con MockServer 8,
  borra una vez las expectativas antiguas, o tendrás ambas copias.
- **Sin cabeceras internas `x-http2-*`.** `x-http2-scheme`, `x-http2-stream-id` y `x-http2-stream-weight` ya no se
  filtran en los mensajes registrados, comparados o reenviados; una expectativa o verificación que nombre alguna debe
  quitarla.
- **Una subida abandonada se registra en `INFO`.** Una subida HTTP/1.1 o HTTP/2 que su cliente abandona a mitad
  registra una entrada `INFO`, no un `ERROR`, y nada en `WARN` ni `ERROR`: una alerta basada en ello deja de saltar.
- **El registro de eventos se retrasa un poco.** Una entrada puede llegar a la consola, a la captura en disco o al panel
  hasta 10 ms más tarde, y la captura en disco escribe por lotes: un cierre forzado puede perder hasta 8 KB de entradas
  aún no volcadas.
- **El plugin de Maven** hace fallar la compilación cuando su servidor no arranca, y **los lanzadores de cliente para
  Windows** (que ejecutan el `mockserver.bat` descargado) entrecomillan su ruta y sus argumentos para `cmd.exe`. Ambos
  arrancan MockServer en Java, no este servidor ([Plugin de Maven](running.md),
  [lanzadores de cliente](running.md)).

## Véase también

- El [registro de cambios](https://github.com/mock-server/mockserver-monorepo/blob/master/changelog.md) de MockServer:
  cada cambio de la serie 9.x, incompatible o no
- [`docs/divergences.md`](../../../divergences.md): cada diferencia conocida con MockServer 9.4.1, con su motivo
- [Comparación con MockServer](comparison.md): lo que gana y cuesta la migración
- [Actualización](upgrading.md): las versiones propias de este servidor
