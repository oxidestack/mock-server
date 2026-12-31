# Configuración

<!-- languages:begin -->
[English](../../../../../guide/configuration.md) · [Русский](../../../../ru/guide/configuration.md) · [中文](../../../../zh/guide/configuration.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/configuration.md: 018f46da5964 -->

Cada ajuste del servidor es una propiedad como `mockserver.maxExpectations`, que puedes fijar en la línea de comandos,
en el entorno, en un archivo de propiedades o mediante la API REST mientras el servidor se ejecuta. Esta página muestra
cómo fijar una, cómo ver qué está usando el servidor y después enumera cada propiedad con su tipo, valor
predeterminado, propiedad del sistema, clave del archivo de propiedades y variable de entorno.

## Fijar una propiedad

Una propiedad `mockserver.fooBar` tiene cuatro formas; cualquiera de ellas la fija:

| Dónde | Forma | Ejemplo |
| --- | --- | --- |
| línea de comandos | `-Dmockserver.fooBar=value` | `mock-server run -p 1080 -Dmockserver.maxExpectations=2000` |
| entorno | `MOCKSERVER_FOO_BAR=value` | `MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server run -p 1080` |
| archivo de propiedades | `mockserver.fooBar=value` | una línea `mockserver.maxExpectations=2000` en `mockserver.properties` |
| archivo JSON, API REST | `"fooBar": value` | `{"maxExpectations": 2000}` |

La variable de entorno es el nombre de la propiedad en snake case en mayúsculas con `MOCKSERVER_` delante. Unos pocos
nombres son excepciones, y la entrada de cada propiedad más abajo da su variable.

### En la línea de comandos

Las opciones `-D` van después del comando; son propiedades del sistema del servidor:

```bash nocheck
mock-server run -p 1080 -Dmockserver.logLevel=DEBUG -Dmockserver.metricsEnabled=true
```

En un contenedor, fija las variables de entorno:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_LOG_LEVEL=DEBUG -e MOCKSERVER_METRICS_ENABLED=true \
  quay.io/oxidestack/mock-server:9.4.1
```

### En un archivo de propiedades

El servidor lee `mockserver.properties` de su directorio de trabajo cuando el archivo está allí; la imagen busca
`/config/mockserver.properties`, en un directorio del que es propietario su usuario. Un archivo que indiques y que no
se pueda leer se informa al arrancar.

- **Tipo** cadena (ruta), **valor predeterminado** `mockserver.properties`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.propertyFile`
- **Variable de entorno:** `MOCKSERVER_PROPERTY_FILE`

```properties
# mockserver.properties del mock del servicio de inventario
mockserver.maxExpectations=2000
mockserver.metricsEnabled=true
mockserver.initializationJsonPath=/config/inventory.json
```

Un archivo de propiedades nunca fija `logLevel`; usa otra forma, o un archivo JSON.

### En un archivo JSON

Un `propertyFile` cuyo nombre termina en `.json` se lee como un objeto JSON de nombres de propiedad sin
`mockserver.`; las listas pueden ser arreglos:

```json
{
  "logLevel": "INFO",
  "maxExpectations": 2000,
  "sslSubjectAlternativeNameDomains": ["localhost", "inventory.test"],
  "enableCORSForAllResponses": true
}
```

```bash nocheck
mock-server run -p 1080 -Dmockserver.propertyFile=/config/mockserver.json
```

`GET /mockserver/configuration` devuelve todas las propiedades en esta forma, así que su salida guardada en un archivo
es una configuración con la que puedes arrancar otro servidor, salvo sus credenciales
([más abajo](#credenciales-al-leer-la-configuración-de-vuelta)).

### Mientras el servidor se ejecuta

`PUT /mockserver/configuration` recibe el mismo JSON y cambia el servidor en ejecución al instante, sea cual sea la
forma en que se arrancó. Responde `200` con toda la configuración tal como queda ahora:

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevel": "DEBUG", "maxLoggedMatchFailures": 10}'
```

- Una petición se aplica entera o no se aplica: los ajustes de autenticación y de TLS cambian a la vez, y una petición
  con un valor no válido se responde con `400` y no cambia nada.

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"maxLogEntries": -5}'
  ```

  ```text
  maxLogEntries must be between 0 and 1000000, got: -5
  ```

-  Algunas propiedades se leen solo al arrancar, como [`ringBufferSize`](#tamaño-del-búfer-circular-de-eventos-de-registro); un `PUT` no las
  cambia y registra una advertencia que lo dice. Las propiedades que deciden dónde escribe archivos el servidor, en qué
  confía o quién puede usarlo se fijan al arrancar por seguridad, y sus entradas lo indican.
- Un cambio se aplica al servidor, no a los archivos ni al entorno con los que arrancó; un reinicio los vuelve a leer.

## Ver qué usa el servidor

`--print-config` imprime cada propiedad, su valor y de dónde viene el valor (`default`, `system-property`,
`property-file`, `environment-variable`), y una propiedad que cambiaste muestra el valor predeterminado que sustituyó:

```bash nocheck
MOCKSERVER_MAX_EXPECTATIONS=2000 mock-server --print-config | grep maxExpectations
```

```text
  mockserver.maxExpectations = 2000   [environment-variable]   (default: 15000)
  mockserver.maxExpectationsSizeInBytes = 0   [default]
```

En un servidor en ejecución, `GET /mockserver/config` devuelve lo mismo como JSON, con un campo `default` en cada
propiedad que se cambió, y `?nonDefault=true` conserva solo lo que cambiaste:

```bash
curl -s 'http://localhost:1080/mockserver/config?nonDefault=true'
```

La herramienta MCP [`diagnose_config`](mcp-tools.md#diagnose_config) y la pestaña **Server Info** del panel muestran lo
mismo. Un valor predeterminado calculado a partir de la memoria o de otra propiedad muestra el valor calculado ahora.
Las credenciales se muestran siempre como `***REDACTED***`, sus valores predeterminados también.

**Un nombre mal escrito se informa, no se aplica.** Una propiedad del sistema o clave de archivo `mockserver.*`, o una
variable `MOCKSERVER_*`, que no sea una propiedad conocida se ignora, y el servidor avisa al arrancar, con el nombre de
la propiedad que probablemente querías en la forma que usaste:

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

`--print-config` termina con lo mismo:

```text
Unrecognised configuration, ignored (names only):
  MOCKSERVER_METRICS_ENABLE   [environment variable]   did you mean MOCKSERVER_METRICS_ENABLED?
```

Un nombre que se diferencia de una propiedad solo en mayúsculas o en los separadores (`mockserver.max_expectations`,
`MOCKSERVER_MAXEXPECTATIONS`) también se reconoce. Los nombres no reconocidos aparecen al final de `--print-config`, en
`GET /mockserver/config` con el origen `unrecognised`, bajo `unrecognised` en `diagnose_config` y bajo **Unrecognised
(ignored)** en Server Info; solo se muestra el nombre, nunca el valor, de modo que una credencial mal escrita no se
revela. Una propiedad que se lee solo como propiedad del sistema, como
[`jsonSchemaAllowRemoteRefs`](#resolución-remota-de-ref-en-json-schema), se informa del mismo modo cuando está en el archivo o
en el entorno, con su forma `-D`.

## Puntos de partida

Tres configuraciones para copiar y ajustar.

**En un portátil:** pequeña, verbosa, abierta a las pruebas en el navegador.

```properties
mockserver.devMode=true
mockserver.logLevel=DEBUG
mockserver.enableCORSForAPI=true
mockserver.enableCORSForAllResponses=true
```

**En CI**, con varios servidores en un mismo runner: memoria acotada, expectativas desde un archivo, un registro
silencioso.

```properties
mockserver.logLevel=WARN
mockserver.maxExpectations=1024
mockserver.maxLogEntries=4096
mockserver.initializationJsonPath=/ci/inventory.json
```

**Compartida por un equipo:** límites mayores, métricas, sin CORS y TLS con tus propios certificados
([configuración de TLS](#configuración-de-tls)).

```properties
mockserver.logLevel=INFO
mockserver.maxExpectations=16384
mockserver.maxLogEntries=65536
mockserver.metricsEnabled=true
mockserver.enableCORSForAPI=false
mockserver.enableCORSForAllResponses=false
```

Los ajustes que los lectores cambian con más frecuencia:

| Propiedad | Valor predeterminado | Cámbiala a |
| --- | --- | --- |
| [`logLevel`](#nivel-de-registro) | `INFO` | `DEBUG` mientras una petición no coincide; `WARN` en CI |
| [`devMode`](#modo-dev) | `false` | `true` en un portátil: 1000 expectativas y entradas de registro |
| [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria) | según la memoria, hasta 250 000 | menos con tasas de peticiones altas o cuerpos grandes |
| [`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes) | según la memoria | más para conservar más historial, `0` para acotar solo por número |
| [`maxExpectations`](#máximo-de-expectativas-que-se-guardan-en-memoria) | según la memoria, hasta 15 000 | menos en un host pequeño |
| [`maxSocketTimeout`](#tiempo-límite-máximo-de-socket-en-milisegundos) | `20000` | más para servicios de destino lentos (con `maxFutureTimeout` por encima de 90 s) |
| [`initializationJsonPath`](#ruta-del-archivo-json-de-inicialización-de-expectativas) | ninguno | expectativas cargadas al arrancar |
| [`metricsEnabled`](#activar-métricas) | `false` | `true` para métricas de Prometheus |
| [`enableCORSForAllResponses`](#activar-cors-para-todas-las-respuestas) | `false` | `true` cuando un navegador llama a los mocks desde otro origen |
| [`proxyRemoteHost`](#host-remoto-del-proxy), [`proxyRemotePort`](#puerto-remoto-del-proxy) | ninguno | reenviar a un servicio real lo que ninguna expectativa coincide |

## Cómo se lee un valor

```mermaid
flowchart TD
    accTitle: De dónde toma el servidor el valor de una propiedad, gana la primera coincidencia
    P["PUT /mockserver/configuration"] --> S["propiedad del sistema -Dmockserver.name"]
    S --> F["clave del archivo de propiedades"]
    F --> E["variable de entorno MOCKSERVER_NAME"]
    E --> D["valor predeterminado integrado"]
```

Una propiedad toma el primero de estos orígenes que la fije; un valor en blanco cuenta como no fijado:

1. un `PUT /mockserver/configuration` mientras el servidor se ejecuta;
2. una propiedad del sistema: `-Dmockserver.<name>` en la línea de comandos, o un valor fijado en código Java, que el
   [lanzador Java](../../../java-launcher.md) transmite como tal;
3. el archivo de propiedades;
4. la variable de entorno;
5. el valor predeterminado.

`serverPort`, `proxyRemoteHost`, `proxyRemotePort` y `logLevel` los lee primero el lanzador, en este orden: la opción de
la línea de comandos (`-p`, `--proxy-to`, `-l`), la propiedad del sistema, `MOCKSERVER_<NAME>`, una variable corta
(`SERVER_PORT`, `PROXY_REMOTE_HOST`, `PROXY_REMOTE_PORT`, `LOG_LEVEL`) y luego el archivo de propiedades. La imagen
fija `SERVER_PORT=1080`, que un `mockserver.serverPort` en el archivo sustituye.

Los archivos y el entorno se leen una sola vez, al arrancar. La mayoría de las propiedades se vuelven a leer en cada
petición, así que un `PUT` surte efecto al instante; unas pocas, como `nioEventLoopThreadCount`, se leen solo al
arrancar.

### Credenciales al leer la configuración de vuelta

Las propiedades que guardan un secreto (contraseñas, tokens, claves de API, claves privadas, claves de la nube y
cadenas de conexión: `proxyAuthenticationPassword`, `dataPlaneBearerAuthenticationToken`, `clusterFanInPeerAuthToken`,
`llmApiKey`, `blobStoreSecretAccessKey` y el resto) se pueden escribir pero nunca leer: `GET /mockserver/configuration`
las omite o las enmascara. Enviar con un `PUT` la salida de un `GET` deja las credenciales como están; una configuración
guardada a partir de ella necesita que se vuelvan a indicar sus credenciales en otro servidor.

Cinco propiedades vuelven enmascaradas, de modo que el resto de su valor se puede leer y editar:

- **Todo el valor es el secreto:** `llmApiKey`, `prometheusRemoteWriteBearerToken` y
  `prometheusRemoteWriteBasicAuthPassword` se leen de vuelta como `***REDACTED***`. Reenviarlo no cambia nada. Para
  cambiar una, envía el nuevo secreto en su lugar; una cadena vacía la borra. Un valor que aún contiene la máscara
  (`sk-***REDACTED***`) se ignora con una advertencia.
-  **El secreto es parte del valor:** [`prometheusRemoteWriteHeaders`](#prometheus-remote-write-envío-de-métricas) enmascara
  cada cabecera de credencial, y [`llmBackendsConfig`](#backend-llm-en-tiempo-de-ejecución-opcional) cada campo de credencial
  (`apiKey`, `token`, `secret`, `password` y similares), de modo que el resto sigue legible. Reenvía el valor con las
  máscaras intactas y edita el resto (renombra una cabecera, añade una, cambia `X-Scope-OrgID` de `tenant-a` a
  `tenant-b`): el servidor devuelve cada secreto a su sitio. Para rotar uno, sustituye esa máscara entera por el nuevo
  secreto. Nunca pegues de vuelta el secreto real para sortear una máscara. Una máscara con texto adjunto
  (`Api-Key=***REDACTED***-new`, `Authorization=Bearer ***REDACTED***`), una cabecera renombrada de modo que su valor no
  se pueda encontrar (cambiar solo su capitalización está bien, salvo que dos nombres pasen a diferir solo en las
  mayúsculas), o un valor real que contenga la propia máscara, hace que el servidor no aplique nada del valor, conserve
  lo que tiene y registre una advertencia.

`GET /mockserver/config`, `--print-config` y la pestaña Server Info enmascaran todas las credenciales, incluidas las que
`GET /mockserver/configuration` omite: una máscara copiada de ellos en un `PUT` no se guarda. El servidor conserva la
credencial que tiene, registra una advertencia con el nombre de la propiedad y aplica el resto de la petición. Fija esa
propiedad a su valor real, o a un valor vacío para quitarla.

### Valores predeterminados que cambiarán

Está previsto que cuatro valores predeterminados pasen a ser más seguros en una futura versión mayor:
[`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf) a `true`,
[`localBoundIP`](#ip-local-de-enlace-para-aceptar-conexiones-de-socket) a `127.0.0.1`,
[`attemptToProxyIfNoMatchingExpectation`](#intentar-hacer-proxy-de-la-petición-si-no-hay-expectativa-coincidente) a `false`, y los
límites [`maxInitialLineLength`](#longitud-máxima-de-la-línea-inicial-de-una-petición-http),
[`maxHeaderSize`](#tamaño-máximo-de-las-cabeceras-de-una-petición-http)
y [`maxChunkSize`](#tamaño-máximo-de-fragmento-de-una-petición-http) a `8192`, `16384` y `16384`. Mientras uno no esté fijado, el
primer servidor que arranque registra una advertencia que dice qué cambiará; fíjalo al valor que quieras, cualquiera de
los dos valores en el caso de los interruptores, y la advertencia desaparece.

## Desde código Java

Funcionan tanto `ConfigurationProperties` del cliente Java (setters estáticos, globales a la JVM, guardados como
propiedades del sistema) como `Configuration` (un objeto por servidor, que se pasa a `ClientAndServer` y a
`MockServerClient`, y recurre a `ConfigurationProperties` para lo que no fija). Con el [lanzador Java](../../../java-launcher.md),
`ClientAndServer` y las integraciones de JUnit y Spring arrancan este servidor como un proceso: recibe las propiedades
del sistema `mockserver.*` de la JVM en ese momento, y los valores de una `Configuration` como opciones
`-Dmockserver.*`. Un valor de `Configuration` sin forma de propiedad, o que contenga un objeto Java (un listener, un
`Delay`), lanza una excepción al pasarlo. Con `@MockServerTest`, las propiedades `mockserver.` de la anotación van a la
`Configuration` de ese servidor, no a la JVM, de modo que las pruebas en paralelo no las comparten.

```java
ClientAndServer mockServer = ClientAndServer.startClientAndServer(
    Configuration.configuration().maxExpectations(2000).metricsEnabled(true), 1080);
```

El plugin de Maven, el starter de Spring Boot y `java -jar` del jar del servidor Java no son lanzadores de este
servidor: usa la imagen o el binario ([Ejecutar el servidor](running.md)).

## Línea de comandos

| Comando | Qué hace |
| --- | --- |
| `run` (el predeterminado) | arranca el servidor: `-p, --port`, `-l, --log-level`, `--init`, `--openapi`, `--persist`, `--proxy-to`, `--validate-openapi`, `--validate-enforce`, `--watch`, `--dev`, `--proxy-setup`, `--extensions`, `-D<key>=<value>` |
| `ui` | lo arranca y abre el panel en un navegador |
| `proxy --to <host[:port]>` | lo arranca como proxy de reenvío |
| `openapi <spec>` | lo arranca con expectativas a partir de una especificación OpenAPI |
| `import <file> -p <port>` | carga expectativas desde un archivo JSON en un servidor en ejecución (`-H` para su host) |
| `lint <file>...` | encuentra expectativas que nunca pueden coincidir; `--json`, `--strict`; no necesita servidor |
| `demo` | lo arranca con algunas expectativas de ejemplo |
| `version`, `help` | |
| `healthcheck` | la comprobación de estado de la imagen |
| `migrate` | encuentra qué en un repositorio depende de un servidor empaquetado para la JVM y aplica las reescrituras mecánicas |

`mock-server --print-config` imprime la [configuración en uso](#ver-qué-usa-el-servidor). También se aceptan las
opciones `-serverPort`, `-proxyRemotePort`, `-proxyRemoteHost` y `-logLevel`.

## Ajustes propios de Rust

El servidor no es una JVM, así que unas pocas entradas que configuran una tienen aquí un significado propio:

- **Opciones de JVM.** `JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `JVM_OPTIONS`, `MOCKSERVER_JAVA_OPTS`, `_JAVA_OPTIONS` y
  `JDK_JAVA_OPTIONS` no se leen, salvo las opciones de heap (`-Xmx`, `-XX:MaxHeapSize=`, `-XX:MaxRAM=`,
  `-XX:MaxRAMPercentage=`, `-XX:MinRAMPercentage=`) en `JAVA_TOOL_OPTIONS`, `JDK_JAVA_OPTIONS` y `_JAVA_OPTIONS`, que
  dimensionan los [valores predeterminados según la memoria](#configuración-del-uso-de-memoria). Un `-Dmockserver.<key>` dentro
  de ellas no se aplica; `mock-server migrate` lo reescribe como variable de entorno. Cuando hay alguna de ellas, o los
  ajustes de abajo, el servidor imprime una advertencia al arrancar: `JVM-only settings have no effect in mock-server: [...]`.
- **Ajustes de hilos.** [`nioEventLoopThreadCount`](#número-de-hilos-del-bucle-de-eventos) fija los hilos de trabajo;
  [`actionHandlerThreadCount`](#número-de-hilos-del-manejador-de-acciones) dimensiona el pool de plantillas;
  [`clientNioEventLoopThreadCount`](#número-de-hilos-del-bucle-de-eventos-del-cliente) y
  [`webSocketClientEventLoopThreadCount`](#número-de-hilos-del-bucle-de-eventos-del-cliente-websocket) no hacen nada.
  [`useNativeTransport`](#usar-transporte-nativo-epoll) conserva un efecto.
- **Las plantillas JavaScript** necesitan un motor que el servidor no tiene, así que los ajustes `javascript*` no hacen
  nada.
- **Los archivos de registro** (`logback.xml`, `logging.properties`) no tienen equivalente: los niveles vienen de
  [`logLevel`](#nivel-de-registro) y [`logLevelOverrides`](#sustituciones-del-nivel-de-registro-por-categoría), y `RUST_LOG` filtra la consola.
- **Ubicaciones del class path.** Una propiedad que nombra un recurso del class path (un certificado, una clave, un
  archivo JSON) se busca en los directorios y jars de `MOCK_SERVER_CLASS_PATH`, que el lanzador Java fija al class path
  de la JVM de pruebas, y luego en el sistema de archivos. Los recursos incluidos, como la CA predeterminada, van
  integrados en el binario. La imagen de contenedor la fija en `/mockserver.jar:/libs/*:/extensions/*`, de modo que se
  encuentran los recursos de los jars montados en `/libs` o `/extensions` (no los archivos sueltos de esas carpetas);
  un valor propio sustituye esa lista.

### Plugins

Las clases de callback, las clases de inicialización y similares vienen de plugins de callback ([plugins de
callback](../../../callback-plugins.md)), indicados como un class path. La imagen fija `/libs:/extensions`.

- **Tipo** lista de archivos y directorios, **valor predeterminado** vacío; `/libs:/extensions` en la imagen

### Módulos de almacén de blobs en la nube

Los almacenes en la nube de [`blobStoreType`](#tipo-de-almacén-de-blobs) están integrados y quedan disponibles al indicarlos
aquí, como lo estaría el módulo de un almacén en un class path.

- **Tipo** lista de `s3`, `gcs`, `azure`, **valor predeterminado** vacío

### Versión informada

La versión que el servidor informa a los clientes: en el encabezado de respuesta `version`, en la respuesta de
`PUT /mockserver/status`, en la información de compilación de las métricas y en la información del servidor MCP. El cliente
Java compara su versión mayor y menor con ella y rechaza un servidor que difiera, así que un conjunto de pruebas fijado a un
cliente Java más antiguo, como 5.15.0, la fija a la versión del cliente y se ejecuta con esta imagen sin cambios
([Compatibilidad de los clientes](client-compatibility.md)). Solo cambia la versión informada; el servidor ofrece la misma API.
Un valor que no sean de dos a cuatro números separados por puntos, con un `-calificador` opcional, se ignora. Se lee al
arrancar y no se puede cambiar con `PUT /mockserver/configuration`.

- **Tipo** versión, como `5.15.0`, **valor predeterminado** la versión de la imagen, `9.4.1`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.reportedVersion`
- **Variable de entorno:** `MOCKSERVER_REPORTED_VERSION`

## Configuración de registro y métricas

Lo que el servidor imprime, lo que guarda en su registro de eventos y lo que cuenta.

| Propiedad | Valor predeterminado | En resumen |
| --- | --- | --- |
| [`logLevel`](#nivel-de-registro) | `INFO` | el nivel más bajo que el servidor registra e imprime |
| [`disableSystemOut`](#desactivar-el-registro-en-la-salida-estándar) | `false` | deja de imprimir en stdout; el registro de eventos sigue registrando |
| [`disableLogging`](#desactivar-todo-el-registro) | `false` | deja de imprimir nada; el registro de eventos sigue registrando |
| [`compactLogFormat`](#formato-de-registro-compacto) | `false` | una línea por petición en stdout |
| [`logLevelOverrides`](#sustituciones-del-nivel-de-registro-por-categoría) | vacío | un nivel por categoría o por tipo de evento |
| [`detailedMatchFailures`](#fallos-de-coincidencia-detallados) | `true` | indica qué campo impidió que una petición coincidiera |
| [`maxLoggedMatchFailures`](#máximo-de-fallos-de-coincidencia-registrados) | `50` | cuántos eventos de «no coincidió» escribe una petición |
| [`detailedVerificationFailures`](#fallos-de-verificación-detallados) | `true` | una diferencia y un resumen en una verificación fallida |
| [`failVerificationOnEvictedLog`](#hacer-fallar-la-verificación-cuando-el-registro-de-eventos-ha-descartado-entradas) | `true` | hace fallar una verificación de límite superior sobre un registro incompleto |
| [`metricsEnabled`](#activar-métricas) | `false` | sirve métricas de Prometheus |

### Nivel de registro

El nivel más bajo de evento que el servidor guarda en su registro de eventos e imprime, salvo que la impresión esté
[desactivada](#desactivar-el-registro-en-la-salida-estándar). `TRACE` registra lo máximo, `OFF` nada. El nivel se puede cambiar
mientras el servidor se ejecuta.

- **Tipo** cadena, **valor predeterminado** `INFO`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.logLevel`
- **Variable de entorno:** `MOCKSERVER_LOG_LEVEL`

Los valores son `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` y `OFF`; los nombres de `java.util.logging` `FINEST`, `FINE`,
`WARNING` y `SEVERE` se leen como `TRACE`, `DEBUG`, `WARN` y `ERROR`. En la línea de comandos, `-l DEBUG` (o
`--log-level DEBUG`) también lo fija. Un archivo de propiedades nunca lo aporta; un archivo de configuración JSON sí.

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"logLevel": "DEBUG"}'
```

### Desactivar el registro en la salida estándar

Impide que el servidor imprima líneas de registro en stdout. Los errores al arrancar siguen yendo a stderr. El registro
de eventos no se toca: las verificaciones, `PUT /mockserver/retrieve?type=LOGS` y el panel ven todos los eventos, y no
se ahorra memoria. Úsalo para mantener silenciosa la consola de CI.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.disableSystemOut`
- **Variable de entorno:** `MOCKSERVER_DISABLE_SYSTEM_OUT`

### Desactivar todo el registro

Detiene todas las líneas de registro que el servidor imprimiría. Igual que con
[`disableSystemOut`](#desactivar-el-registro-en-la-salida-estándar), el registro de eventos sigue guardando las peticiones y
respuestas recibidas, así que la verificación, la recuperación de registros y el panel siguen funcionando y el uso de
memoria no cambia. Para usar menos memoria, baja [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria) o
[`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes), o sube el nivel de registro.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.disableLogging`
- **Variable de entorno:** `MOCKSERVER_DISABLE_LOGGING`

### Formato de registro compacto

Imprime una línea por evento en stdout, con el método, la ruta, el estado y el id de la expectativa, en lugar de la
petición y la respuesta como JSON con sangría. El registro de eventos, la verificación, la recuperación de registros y
el panel conservan todo el detalle.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.compactLogFormat`
- **Variable de entorno:** `MOCKSERVER_COMPACT_LOG_FORMAT`

Una petición respondida por la expectativa `inventory-42`, tal como la imprime el formato predeterminado (las cabeceras
de la petición recortadas aquí):

```text
INFO mock_server::request_lifecycle: port=1080 returning response:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 for request:

  {
    "method" : "GET",
    "path" : "/inventory/42",
    "headers" : { ... }
  }

 for action:

  {
    "statusCode" : 200,
    "body" : "{\"sku\":\"42\",\"inStock\":7}"
  }

 from expectation:

  inventory-42
```

y en el formato compacto:

```text
INFO mock_server::request_lifecycle: port=1080 received request: GET /inventory/42
INFO mock_server::matching: port=1080 request: GET /inventory/42 matched expectation: inventory-42
INFO mock_server::request_lifecycle: port=1080 returning response: 200 for request: GET /inventory/42 for action: 200 from expectation: inventory-42
```

Combinado con [`logLevelOverrides`](#sustituciones-del-nivel-de-registro-por-categoría), da una consola corta: por ejemplo
`-Dmockserver.compactLogFormat=true -Dmockserver.logLevelOverrides='{"SERVER":"WARN"}'` oculta además las líneas de
arranque y parada.

### Sustituciones del nivel de registro (por categoría)

Un objeto JSON que fija un nivel para una categoría de eventos, o para un tipo de evento, por encima del
[`logLevel`](#nivel-de-registro) global. El nivel de un tipo de evento prevalece sobre el de su categoría, y el de una categoría
sobre el global.

- **Tipo** objeto JSON, **valor predeterminado** vacío: el `logLevel` global se aplica a todos los eventos

| Categoría | Tipos de evento que incluye |
| --- | --- |
| `MATCHING` | `EXPECTATION_MATCHED`, `EXPECTATION_NOT_MATCHED`, `NO_MATCH_RESPONSE` |
| `REQUEST_LIFECYCLE` | `RECEIVED_REQUEST`, `FORWARDED_REQUEST`, `EXPECTATION_RESPONSE`, `TEMPLATE_GENERATED` |
| `EXPECTATION_MANAGEMENT` | `CREATED_EXPECTATION`, `UPDATED_EXPECTATION`, `REMOVED_EXPECTATION`, `CLEARED` |
| `VERIFICATION` | `VERIFICATION`, `VERIFICATION_FAILED`, `VERIFICATION_PASSED`, `RETRIEVED` |
| `SERVER` | `SERVER_CONFIGURATION`, `AUTHENTICATION_FAILED`, `OPENAPI_RESPONSE_VALIDATION_FAILED` |
| `GENERAL` | `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`, `EXCEPTION` |

Una sustitución solo puede ocultar eventos: un evento por debajo del nivel global nunca se produce, así que con
`logLevel=WARN` la sustitución `{"EXPECTATION_MATCHED":"INFO"}` no muestra nada más. Baja primero el nivel global y
luego sube las categorías ruidosas. Las sustituciones se aplican a stdout y al panel; el registro de eventos que lee la
verificación conserva todos los eventos.

Para mantener las coincidencias en la consola y ocultar los eventos de «no coincidió»:

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration \
  -d '{"logLevelOverrides": {"MATCHING": "WARN", "EXPECTATION_MATCHED": "INFO"}}'
```

Como variable de entorno, `MOCKSERVER_LOG_LEVEL_OVERRIDES='{"MATCHING":"WARN","EXPECTATION_MANAGEMENT":"WARN"}'` oculta
los eventos de coincidencia y de gestión de expectativas. Un valor que no sea JSON válido, dado como propiedad del
sistema o como variable de entorno, se ignora.

### Fallos de coincidencia detallados

Cuando una petición se compara con una expectativa con la que no coincide, el evento que registra el servidor nombra cada
campo que difirió y por qué. [Solución de problemas de coincidencia](troubleshooting-matching.md) muestra cómo leerlo.
Desactívalo para eventos más cortos.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.detailedMatchFailures`
- **Variable de entorno:** `MOCKSERVER_DETAILED_MATCH_FAILURES`

### Máximo de fallos de coincidencia registrados

Con `INFO`, una petición escribe un evento «la petición no coincidió con la expectativa» por cada expectativa con la que
se compara y no coincide, hasta este número. Con mil expectativas y sin límite, cada petición sin coincidencia escribiría
mil eventos, desplazando a las peticiones recibidas que cuentan las verificaciones.

- **Tipo** entero, **valor predeterminado** `50`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxLoggedMatchFailures`
- **Variable de entorno:** `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES`

- Los eventos se escriben en el orden en que se comparan las expectativas; una vez almacenados 64 o más, van primero los
  de aquellas cuyo método y ruta pueden coincidir. Una expectativa OpenAPI escribe un evento por operación.
- Todas las expectativas se comparan igualmente: cuál responde, el evento de la coincidencia más cercana y la cabecera de
  la coincidencia más cercana no cambian. Para una petición que no coincidió con nada, el evento de la coincidencia más
  cercana termina con cuántos eventos se omitieron, por ejemplo
  `990 further did-not-match entries were not logged (maxLoggedMatchFailures)`.
- Un valor negativo (`-1`) los escribe todos; fíjalo cuando una prueba o herramienta cuente un evento por expectativa.
  `0` no escribe ninguno.
- Las herramientas MCP y del panel que explican una discrepancia vuelven a calcular su respuesta cuando se les pide, así
  que este límite no las cambia; el registro del panel solo lista los eventos escritos.

### Fallos de verificación detallados

El mensaje de una verificación fallida muestra en qué se diferenció cada petición registrada de la esperada, campo por
campo, y termina con un bloque `verification summary:`: cuántas peticiones coincidentes se esperaban y cuántas se
encontraron, las tres peticiones registradas más cercanas (con cada campo que difirió) y cuántas peticiones llegaron
después de que empezara la verificación, lo que dice si una verificación con `timeout` vio algún tráfico. El bloque de
una verificación de respuestas abarca las respuestas; el de una secuencia nombra el paso que falló y las peticiones más
cercanas a él. El bloque se añade después del resto del mensaje, de modo que el código que lee el inicio del mensaje no
se ve afectado.

Desactívalo para mensajes cortos.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.detailedVerificationFailures`
- **Variable de entorno:** `MOCKSERVER_DETAILED_VERIFICATION_FAILURES`

### Hacer fallar la verificación cuando el registro de eventos ha descartado entradas

El registro de eventos está acotado (por [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria) y
[`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes)), descarta sus entradas más antiguas cuando se llena y, en
un servidor muy ocupado, puede perder eventos antes de registrarlos. Una vez que faltan entradas, una verificación de
que una petición **no** se hizo, o no se hizo más de *n* veces, ya no puede distinguir «nunca enviada» de «enviada y
luego olvidada».

Con esto activado, una verificación con límite superior falla cuando el registro ha perdido entradas desde su último
reinicio, y su mensaje dice qué se perdió, cuántas entradas y cómo solucionarlo. El panel muestra lo mismo en la entrada
`VERIFICATION_FAILED`. Una entrada perdida solo puede hacer que un recuento salga demasiado bajo, así que una
verificación con solo un límite inferior nunca se ve afectada.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.failVerificationOnEvictedLog`
- **Variable de entorno:** `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG`

| Verificación | Falla con un registro con pérdidas | Por qué |
| --- | --- | --- |
| `never()` | sí | como máximo 0 |
| `atMost(n)` | sí | como máximo *n* |
| `exactly(n)` | sí | como máximo *n* |
| `once()` | sí | exactamente una: una segunda llamada perdida pasaría inadvertida |
| `between(a, b)` | sí | como máximo *b* |
| `atLeast(n)` | no | sin límite superior |
| `verify(request)` sin recuento | no | al menos una |

El mensaje nombra solo las causas que ocurrieron desde el último reinicio:

| El mensaje dice | Qué pasó | Qué hacer |
| --- | --- | --- |
| **DROPPED** … because the ring buffer was full | Los eventos llegaron más rápido de lo que el registro podía anotarlos | Fija el nivel de registro en `WARN` o `ERROR`, o baja [`maxLoggedMatchFailures`](#máximo-de-fallos-de-coincidencia-registrados) (a `10`, por ejemplo). Un [`ringBufferSize`](#tamaño-del-búfer-circular-de-eventos-de-registro) mayor solo absorbe ráfagas cortas. |
| **DROPPED** … exceeded the in-flight byte budget | Los cuerpos en espera de registrarse superaron su presupuesto de memoria | Fija el nivel de registro en `WARN` o `ERROR`, o sube [`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes) por encima de la cifra del mensaje. `maxLoggedBodyBytes` no ayuda. |
| **EVICTED** … maximum number of entries | El registro alcanzó `maxLogEntries` | Sube [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria), sube el nivel de registro o baja `maxLoggedMatchFailures`: con `INFO` una petición registra dos entradas más una por cada expectativa con la que no coincidió (50 como máximo por defecto). |
| **EVICTED** … maximum size in bytes | El registro alcanzó `maxEventLogSizeInBytes` | Sube `maxEventLogSizeInBytes`, o fija [`maxLoggedBodyBytes`](#máximo-de-bytes-de-cuerpo-registrados-por-entrada) para que cada entrada sea más pequeña. |

Reiniciar el servidor, o borrar todo el registro, entre pruebas también borra este estado; borrar solo las entradas de
una petición no lo hace. Fíjalo en `false` y esas verificaciones pueden pasar sobre un registro incompleto.

### ClientAndServer abre la interfaz con el nivel de registro DEBUG

Lo lee el `ClientAndServer` del cliente Java, y también el [lanzador Java](../../../java-launcher.md): con el nivel de registro
en `DEBUG`, abre el panel en el navegador predeterminado al arrancar.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.launchUIForLogLevelDebug`
- **Variable de entorno:** `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG`

### Activar métricas

Cuenta lo que hace el servidor y sirve los contadores en formato de texto de Prometheus en `GET /mockserver/metrics`,
con las series estándar del proceso (`process_cpu_seconds_total`, `process_resident_memory_bytes`, `process_open_fds` y
el resto). [Observabilidad](observability.md) enumera las series.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.metricsEnabled`
- **Variable de entorno:** `MOCKSERVER_METRICS_ENABLED`

```bash
curl -s -X PUT http://localhost:1080/mockserver/configuration -d '{"metricsEnabled": true}'
```

### Umbral de petición lenta

Una petición reenviada cuyo viaje de ida y vuelta tarda más de este número de milisegundos registra una entrada `WARN` y,
con las [métricas](#activar-métricas) activadas, suma uno a `mock_server_slow_requests_total`. `0` desactiva la
comprobación. [Latencia de red](network-latency.md) la muestra en uso.

- **Tipo** entero (milisegundos), **valor predeterminado** `0` (desactivado)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.slowRequestThresholdMillis`
- **Variable de entorno:** `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`

### Etiquetas del histograma de duración de peticiones por método

Añade el histograma `mock_server_request_duration_by_method_seconds`, etiquetado con el método HTTP, para percentiles de
latencia por método. Sus etiquetas son solo los métodos estándar, así que su tamaño está acotado. Necesita
[`metricsEnabled`](#activar-métricas); [Latencia de red](network-latency.md) tiene consultas de ejemplo.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.metricsRequestDurationRouteLabels`
- **Variable de entorno:** `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS`

### Listener de eventos de registro personalizado

Un listener de eventos de registro es un objeto Java (`Configuration.logEventListener(...)`,
`ClientAndServer.setLogEventListener(...)`) y no tiene forma de propiedad. El servidor se ejecuta fuera de la JVM de la
prueba, así que con el [lanzador Java](../../../java-launcher.md) el primero lanza una excepción cuando arranca el servidor y
el segundo lanza `UnsupportedOperationException`. En su lugar, lee los eventos con `PUT /mockserver/retrieve?type=LOGS`:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS'
```

## Modo de desarrollo

### Modo dev

Dimensiona el servidor para un portátil o una suite de pruebas: [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria)
y [`maxExpectations`](#máximo-de-expectativas-que-se-guardan-en-memoria) pasan a `1000` cada uno en lugar de sus valores
predeterminados según la memoria. Un valor que fijes para cualquiera de los dos, por cualquier medio, sigue
prevaleciendo. Mientras el modo dev está en vigor, el servidor registra una línea `INFO` con los tamaños que usa y cómo
cambiarlos.

- **Tipo** booleano, **valor predeterminado** `false`; la regla JUnit 4 y la extensión JUnit 5 del cliente Java lo fijan en `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.devMode`
- **Variable de entorno:** `MOCKSERVER_DEV_MODE`

`mock-server run --dev` lo fija en la línea de comandos.

La regla JUnit 4 (`MockServerRule`) y la extensión JUnit 5 (`MockServerExtension`) lo activan, porque una suite que
arranca muchos servidores de vida corta es la que más gana con la huella pequeña (de unos 117 MB a unos 52 MB con 32
servidores). Su coste es el registro de 1000 entradas: una prueba que registra más de 1000 entradas contra un servidor
pierde las más antiguas, y un `verify` que las necesita deja de coincidir. Sube `maxLogEntries` y `maxExpectations`, o
fija `devMode=false`. La integración con Spring y un `ClientAndServer` que construyas tú no lo activan. El ajuste es
global a la JVM de pruebas: una vez que una regla o extensión de JUnit se ha ejecutado en un fork, un `ClientAndServer`
arrancado después en ese fork también recibe los tamaños pequeños, salvo que fije los suyos.

## Configuración del uso de memoria

El servidor guarda sus expectativas y su registro de eventos en memoria, cada uno acotado por un número y, opcionalmente,
por bytes. Varios valores predeterminados se dimensionan a partir de la memoria: del heap que se daría a una JVM con el
mismo límite, que es el 45 % del límite de memoria del contenedor, o de la memoria de la máquina cuando no hay ninguno,
aplicando `-Xmx` y las demás opciones de heap de `JAVA_TOOL_OPTIONS`, `JDK_JAVA_OPTIONS` o `_JAVA_OPTIONS`. Esa cifra es
solo una entrada para los valores predeterminados: el servidor no tiene heap ni recolector de basura, y libera la
memoria de una entrada cuando se descarta. Su memoria residente crece unos 4,6 KiB por entrada de registro retenida con
cuerpos pequeños ([Operaciones](operations.md)). [Dimensionar la memoria](#guía-de-ajuste-de-la-memoria) reúne estos
ajustes.

### Máximo de expectativas que se guardan en memoria

El mayor número de expectativas que guarda el servidor. Cuando está lleno, añadir una descarta la expectativa más
antigua de menor prioridad.

-  **Tipo** entero, **valor predeterminado** según la memoria: el heap supuesto en KB dividido entre 10, como máximo `15000`; `1000` cuando no
  se puede leer ningún límite de memoria
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxExpectations`
- **Variable de entorno:** `MOCKSERVER_MAX_EXPECTATIONS`

El valor predeterminado se calcula una sola vez, al arrancar, a partir del heap supuesto (arriba), no de la memoria en
uso: un heap de 256 MB da unas 15 000. Una expectativa con un cuerpo grande ocupa más memoria que una pequeña; baja el
número cuando sean grandes.

### Tamaño máximo de las expectativas en bytes

Un presupuesto en bytes para las expectativas, además del número: cuando su tamaño estimado lo supera, se descartan las
expectativas más antiguas de menor prioridad hasta que quepan. Detecta lo que un número no puede, como unas pocas
expectativas con cuerpos de 10 MB; un comparador de petición JSON es el caso más pesado, ya que su árbol analizado
ocupa muchas veces el tamaño de su texto. La primera expulsión que causa se registra una vez por servidor.

- **Tipo** entero (bytes), **valor predeterminado** `0` (desactivado)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxExpectationsSizeInBytes`
- **Variable de entorno:** `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES`

Está desactivado por defecto porque descartar una expectativa elimina un mock que configuraste. Actívalo cuando registres
muchas expectativas grandes; alrededor de una octava parte del heap supuesto deja espacio para el registro, los búferes
de red y el resto. Expulsa el primero de los dos límites que se alcance.

### Máximo de entradas de registro que se guardan en memoria

El mayor número de entradas que conserva el registro de eventos: peticiones recibidas, respuestas, resultados de
coincidencia y cualquier otro evento. Cuando está lleno, cada entrada nueva descarta la más antigua. Una petición con
`INFO` genera dos o tres entradas que se conservan sea cual sea el nivel de registro, más una por cada expectativa con
la que no coincidió (véase [`maxLoggedMatchFailures`](#máximo-de-fallos-de-coincidencia-registrados)).

-  **Tipo** entero, **valor predeterminado** según la memoria: el heap supuesto en KB dividido entre 8, como máximo `250000`; `1000` cuando no
  se puede leer ningún límite de memoria
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxLogEntries`
- **Variable de entorno:** `MOCKSERVER_MAX_LOG_ENTRIES`

Con un heap de 256 MB el valor predeterminado es de unas 30 000 entradas, que cubren de 10 000 a 15 000 peticiones.
Bájalo para tasas de peticiones altas o cuerpos grandes. Sirve cualquier valor; no se redondea. Fija cuánto historial se
conserva, no el tamaño del [búfer circular](#tamaño-del-búfer-circular-de-eventos-de-registro) por el que pasan los eventos al entrar.

### Tamaño del búfer circular de eventos de registro

El número de ranuras del búfer que lleva los eventos desde los hilos de petición hasta el único hilo que escribe el
registro de eventos. Solo tiene que absorber ráfagas, así que puede ser mucho menor que el registro. Se lee al arrancar.

- **Tipo** entero, **valor predeterminado** `16384`, o `maxLogEntries` cuando este es menor, redondeado hacia arriba a una potencia de dos
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.ringBufferSize`
- **Variable de entorno:** `MOCKSERVER_RING_BUFFER_SIZE`

Un búfer mayor aguanta una ráfaga corta. No ayuda cuando los eventos llegan más rápido de lo que el hilo de escritura
puede seguir, lo que ocurre con `INFO` en un servidor ocupado: según nuestras propias pruebas de carga, desde unas 8000 a
10 000 peticiones por segundo en seis núcleos con cuatro expectativas (la petición coincide con la última, unas seis
entradas por petición), y a la mitad de esa tasa con diez. Ejecuta con `WARN` o `ERROR`, o mantén `INFO` y baja
[`maxLoggedMatchFailures`](#máximo-de-fallos-de-coincidencia-registrados) (a `10`, por ejemplo).

Cuando el búfer está lleno, se descartan eventos. El primer descarte tras cada reinicio registra una línea `WARN` (`Log
event ring buffer full — dropping log events…`) que nombra ambos remedios, salvo que el registro o stdout estén
desactivados. Con las [métricas](#activar-métricas) activadas, `mock_server_dropped_log_events{reason="ring_full"}` cuenta
los descartes y el panel muestra un aviso que dice qué cambiar. Un búfer menor ahorra algo de memoria en un servidor que
guarda un historial largo pero recibe las peticiones despacio.

### Tamaño máximo del registro de eventos en bytes

Un presupuesto en bytes para el registro de eventos, además de [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria):
un número no puede ver que un cuerpo ocupa 10 MB y otro 10 bytes, así que unos pocos miles de cuerpos grandes (los
esquemas de herramientas de un LLM y su conversación creciente, flujos de eventos acumulados) podrían llenar la memoria
mientras el número sigue bajo. Cuando las entradas conservadas superan el presupuesto, las más antiguas se descartan
hasta que quepan. Expulsa el primero de los dos límites que se alcance.

-  **Tipo** entero (bytes), **valor predeterminado** según la memoria: una veinteava parte del heap supuesto menos 20 MiB con `INFO`, `WARN`,
  `ERROR` y `OFF`, una doceava parte con `DEBUG` y `TRACE`; `0` desactiva el presupuesto
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxEventLogSizeInBytes`
- **Variable de entorno:** `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES`

- **Qué cuenta:** los bytes del cuerpo y de las cabeceras de cada entrada y una sobrecarga fija por entrada, no el
  mensaje renderizado. Una entrada pesa lo mismo cuando se descarta que cuando se añadió.
- **Con un heap de 1 GiB** el valor predeterminado es de unos 50 MiB con `INFO` y `WARN` y 84 MiB con `DEBUG`; con
  2 GiB, unos 101 MiB y 169 MiB. Queda fijo durante la vida del servidor; cambiar el nivel de registro lo cambia junto
  con el tope de espera de abajo.
- **Las entradas que aún esperan a registrarse** tienen su propio tope, el mayor entre este presupuesto y una séptima
  parte del heap supuesto (una doceava parte con `DEBUG` y `TRACE`), para que un presupuesto pequeño no descarte eventos
  durante una ráfaga. Subir el presupuesto por encima de ese tope sube el tope con él; `0` quita ambos. Un presupuesto
  inferior al predeterminado acota solo las entradas conservadas: para acotar también las que esperan, baja
  [`ringBufferSize`](#tamaño-del-búfer-circular-de-eventos-de-registro). Con los valores predeterminados, todo el registro, conservado y en
  espera, se mantiene en torno a una cuarta parte del heap supuesto con cualquier nivel de registro, incluso bajo
  sobrecarga.
- **Cuando se alcanza el tope de espera**, se descartan las entradas nuevas en lugar de agotar la memoria;
  `mock_server_dropped_log_events{reason="in_flight_bytes"}` las cuenta.
- **La expulsión se anuncia:** la primera expulsión registra un `WARN` que nombra el límite alcanzado, su valor y cómo
  conservar más. Con [`failVerificationOnEvictedLog`](#hacer-fallar-la-verificación-cuando-el-registro-de-eventos-ha-descartado-entradas) activado,
  una verificación con límite superior falla entonces en lugar de pasar sobre las entradas que faltan.

[Proxy de tráfico de LLM y de cuerpos grandes](#proxy-de-tráfico-de-llm-y-de-cuerpos-grandes-sin-oom) lo combina con la captura
a disco.

### Máximo de bytes de cuerpo registrados por entrada

Recorta cada cuerpo de petición y de respuesta guardado en el registro de eventos a este número de bytes, y añade la
cabecera `x-mockserver-body-truncated: <original length>` a la copia conservada, de modo que el lector ve que se cortó y
desde qué tamaño. `0` conserva los cuerpos enteros.

- **Tipo** entero (bytes), **valor predeterminado** `0` (sin límite)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxLoggedBodyBytes`
- **Variable de entorno:** `MOCKSERVER_MAX_LOGGED_BODY_BYTES`

- Los mensajes de registro, en la consola y recuperados como texto, citan la copia recortada y muestran su cuerpo en
  base64, ya que un cuerpo recortado se guarda como bytes. Los cuerpos de una expectativa que una entrada nombra o cita
  (la coincidencia más cercana, una expectativa eliminada) se recortan igual, y también la explicación larga de una
  discrepancia, que termina con cuántos caracteres se omitieron. Las expectativas almacenadas no cambian.
- Para los mensajes binarios (no HTTP) que el servidor reenvía o simula, cada entrada muestra el hexadecimal de los
  primeros bytes hasta el límite y la longitud completa: `...(70000 bytes, only the first 4096 logged, maxLoggedBodyBytes)`.
  Un listener de proxy binario sigue recibiendo todos los bytes.
- La [captura a disco](#persistir-las-peticiones-grabadas-en-disco-ndjson) escribe el cuerpo entero antes de recortarlo.
- **Una verificación sobre el contenido del cuerpo falla** contra una entrada recortada: responde `406` donde el cuerpo
  entero daría `202`. Una verificación sobre la ruta, el método o las cabeceras no se ve afectada.

Las respuestas en streaming tienen su propio tope, [`maxStreamingCaptureBytes`](#captura-máxima-del-cuerpo-de-una-respuesta-en-streaming).

### Máximo de WebSockets para expectativas de callback de objeto

El mayor número de clientes de callback WebSocket (una biblioteca cliente que responde a peticiones de una expectativa
por un WebSocket) que el servidor mantiene registrados. Cuando está lleno, registrar uno descarta el más antiguo.

- **Tipo** entero, **valor predeterminado** `1500`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxWebSocketExpectations`
- **Variable de entorno:** `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS`

### Máximo de tramas registradas por WebSocket con proxy

Cuando el servidor retransmite una actualización a WebSocket a un servidor real (ninguna expectativa WebSocket
coincidió), registra las tramas en cada sentido (texto, binario, ping, pong, cierre) y las escribe en el registro de
eventos cuando la conexión se cierra, de modo que las peticiones registradas y el panel muestran la conversación. Pasado
este número de tramas en una conexión, las tramas se siguen retransmitiendo pero no se registran. `0` no registra
ninguna trama; la propia actualización sí se registra.

- **Tipo** entero, **valor predeterminado** `1000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.webSocketProxyMaxRecordedFrames`
- **Variable de entorno:** `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES`

### Tiempo de inactividad de un WebSocket con proxy

Cierra un WebSocket retransmitido cuando ninguno de los dos lados ha enviado nada durante este número de segundos, para
limpiar retransmisiones abandonadas o semiabiertas. `0` mantiene abiertas las retransmisiones inactivas, dejándolas al
keep-alive de TCP, lo que conviene a conexiones que esperan mucho tiempo eventos empujados.

- **Tipo** entero (segundos), **valor predeterminado** `0` (nunca)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.webSocketProxyIdleTimeoutSeconds`
- **Variable de entorno:** `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS`

### Salida del uso de memoria de la JVM

Escribe cifras de memoria en un archivo CSV, `memoryUsage_<yyyy-MM-dd>.csv`, tras cada 50.º cambio en las expectativas o
en el registro de eventos. Sus columnas son `mockServerPort`, `eventLogSize`, `maxLogEntries`, `expectationsSize`,
`maxExpectations`, y luego `residentMemoryBytes`, `virtualMemoryBytes` y `maxResidentMemoryBytes` del proceso.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.outputMemoryUsageCsv`
- **Variable de entorno:** `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV`

### Directorio de salida del uso de memoria de la JVM

Dónde escribe sus archivos [`outputMemoryUsageCsv`](#salida-del-uso-de-memoria-de-la-jvm). Fíjalo antes de que arranque el servidor:
un `PUT /mockserver/configuration` con otro valor se ignora y registra una advertencia, de modo que quien llama a la API
no puede elegir dónde escribe el servidor.

- **Tipo** cadena (directorio), **valor predeterminado** `.`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.memoryUsageCsvDirectory`
- **Variable de entorno:** `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY`

## Guía de ajuste de la memoria

La memoria del servidor es sobre todo su registro de eventos y sus expectativas; cuatro ajustes las acotan.

| Ajuste | Qué acota | Cámbialo cuando |
| --- | --- | --- |
| [`maxLogEntries`](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria) | entradas del registro de eventos | la tasa de peticiones es alta: con miles de peticiones por segundo el valor predeterminado guarda solo segundos de historial de todos modos |
| [`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes) | bytes de cuerpo en el registro de eventos | los cuerpos son grandes |
| [`maxExpectations`](#máximo-de-expectativas-que-se-guardan-en-memoria) | expectativas | las expectativas llevan cuerpos grandes |
| [`logLevel`](#nivel-de-registro) `WARN` | las entradas de «no coincidió» y el trabajo de escribirlas | hay muchas expectativas almacenadas |

Valores de partida, para el heap que suponen los valores predeterminados (el 45 % del límite del contenedor), con cuerpos
de 1 a 5 KB:

| Heap supuesto | `maxExpectations` | `maxLogEntries` | Peticiones conservadas, aprox. |
| --- | --- | --- | --- |
| 256 MB | 1000 | 5000 | 1500 a 2500 |
| 512 MB | 2000 | 15 000 | 5000 a 7500 |
| 1 GB | 5000 | 40 000 | 13 000 a 20 000 |

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=512m \
  -e MOCKSERVER_MAX_EXPECTATIONS=1000 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=5000 \
  quay.io/oxidestack/mock-server:9.4.1
```

### Qué cambia el nivel de registro

Las entradas que lee una verificación, las peticiones recibidas y las respuestas, se conservan con cualquier nivel, así
que cambiar el nivel nunca rompe una verificación. Por debajo de `INFO`, el servidor no construye ni conserva las
entradas de «coincidió» y de «no coincidió porque…» de cada expectativa que compara, que es el mayor coste en la ruta de
coincidencia cuando hay muchas expectativas almacenadas: `WARN` significa menos entradas por petición, menos trabajo por
petición y un hilo de escritura que sigue el ritmo (con `DEBUG` o `TRACE` además amplía en un 70 % aproximadamente el
tope de entradas en espera). No reduce los cuerpos grandes, que están en las entradas que siempre se conservan: el
presupuesto en bytes los acota. El presupuesto en bytes predeterminado del historial conservado es el mismo con `INFO` y
`WARN` y mayor con `DEBUG` y `TRACE`, así que al bajar desde estos, sube `maxEventLogSizeInBytes` si es lo que expulsa.

[`disableLogging`](#desactivar-todo-el-registro) y [`disableSystemOut`](#desactivar-el-registro-en-la-salida-estándar) solo dejan de imprimir;
no ahorran memoria ni tiempo.

### Ajustes para cargas de trabajo comunes

Para una tasa de peticiones alta, con cualquier tamaño de cuerpo:

```bash nocheck
docker run -d --rm -p 1080:1080 -e MOCKSERVER_MAX_LOG_ENTRIES=5000 quay.io/oxidestack/mock-server:9.4.1
```

Para respuestas de más de unos 100 KB:

```bash nocheck
docker run -d --rm -p 1080:1080 --memory=1g \
  -e MOCKSERVER_MAX_LOG_ENTRIES=1000 -e MOCKSERVER_MAX_EXPECTATIONS=100 \
  quay.io/oxidestack/mock-server:9.4.1
```

Para el mayor rendimiento con la menor memoria, verificando solo las últimas peticiones:

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_MAX_LOG_ENTRIES=100 -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.4.1
```

Con muchos comparadores de expresiones regulares sobre patrones y entradas de confianza,
`-e MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS=0` también ejecuta cada regex en línea, sin su protección contra el
backtracking descontrolado ([Tiempo límite de coincidencia de regex](#tiempo-límite-de-coincidencia-de-regex)). Los mismos ajustes
funcionan en Docker Compose (`environment:`) y para el binario (`MOCKSERVER_MAX_LOG_ENTRIES=5000 mock-server run -p 1080`).

### Dimensionar el contenedor

Da siempre al contenedor un límite de memoria (`--memory=1g`, o `resources.limits.memory` en Kubernetes): sin uno, los
valores predeterminados según la memoria se dimensionan a partir de todo el host y el servidor puede guardar más de lo
que el contenedor debería contener. Con una carga representativa, observa la memoria residente, o activa
[`outputMemoryUsageCsv`](#salida-del-uso-de-memoria-de-la-jvm), y fija `maxLogEntries` en lo que permita el límite.

```bash nocheck
docker run -d --rm -p 1080:1080 \
  -e MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV=true -e MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY=/config \
  -v "$(pwd)":/config quay.io/oxidestack/mock-server:9.4.1
```

Un contenedor que supera su límite es terminado por el kernel desde fuera, sin nada en el registro del servidor: sale con
`137`, y `docker inspect --format '{{json .State}}' <container>` muestra `"OOMKilled": true`. Dale un límite mayor o un
`maxLogEntries` menor (y un `maxEventLogSizeInBytes` menor con cuerpos grandes).

`-Xmx` en `JAVA_TOOL_OPTIONS` (por ejemplo `-e JAVA_TOOL_OPTIONS="-Xmx512m"`) cambia el heap a partir del cual se
dimensionan los valores predeterminados; no limita la memoria del servidor.

### Búferes para cuerpos en tránsito

Los cuerpos que pasan por el servidor se guardan en búferes limitados a una cuarta parte del heap supuesto, y al menos
64 MiB: 64 MiB en un contenedor de 512 MiB, 115 MiB en uno de 1 GiB.

- Una respuesta grande para un cliente lento cuesta poco: el servidor se la envía por trozos, a medida que el cliente lee.
- Una respuesta reenviada o con proxy se guarda entera mientras el servidor la recoge, y lo mismo un cuerpo de petición
  mientras llega; varios grandes a la vez pueden alcanzar el límite. También una respuesta a través de un túnel `CONNECT`
  o SOCKS.

Al llegar al límite, se cierra la conexión que a continuación necesita un búfer, que puede no ser la que retiene la
memoria, y el servidor atiende todo lo demás. Un cliente cuya petición se estaba reenviando recibe `502`; un cliente
cuya propia conexión se cerró la ve caerse. El registro dice `direct memory limit (io.netty.maxDirectMemory) reached`.
Para subir el límite, fija `-XX:MaxDirectMemorySize` o `-Dio.netty.maxDirectMemory=<bytes>` en `JAVA_TOOL_OPTIONS`, por
ejemplo `-e JAVA_TOOL_OPTIONS="-XX:MaxDirectMemorySize=256m"`.

### Cuando el servidor se ralentiza bajo carga

Un servidor que va cada vez más lento bajo carga sostenida suele dedicar su tiempo al registro de eventos: registra cada
petición y respuesta sea cual sea el nivel de registro, porque la verificación, las peticiones registradas y el panel
las leen, y un registro lleno descarta y sustituye entradas de continuo. La tasa de peticiones influye en esto más que el
tamaño del cuerpo: incluso la entrada de una respuesta diminuta son sobre todo las cabeceras de la petición y el
contexto de coincidencia. Baja primero `maxLogEntries` y luego aplica el resto de la tabla anterior.

Las conexiones rechazadas o que no llegan a abrirse son otro problema. `Too many open files` significa que al proceso no
le quedan descriptores de archivo: sube `ulimit -n` o el límite `nofile` del contenedor. `Can't assign requested
address` (una `BindException`) significa que la máquina cliente se quedó sin puertos de origen.
[Rendimiento](performance.md) trata ambos. El rendimiento, la latencia y la memoria medidos del servidor están en la
página de [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/).

### Proxy de tráfico de LLM y de cuerpos grandes sin OOM

Cuando el servidor hace de proxy de tráfico con cuerpos grandes, como los esquemas de herramientas de un LLM y sus
conversaciones crecientes, acota el registro de eventos por bytes y conserva el registro completo en disco:

```bash nocheck
MOCKSERVER_MAX_LOG_ENTRIES=5000 \
MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES=268435456 \
MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK=true \
MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH=recordedRequests.ndjson \
  mock-server run -p 1080
```

- Cada intercambio se añade entero a `recordedRequests.ndjson` al completarse, en lotes pequeños cuando el registro se
  ha puesto al día; una entrada expulsada de la memoria permanece en disco, y una terminación brusca pierde como máximo
  los últimos KB.
- El registro de eventos, y por tanto el panel, conserva los últimos 256 MB de cuerpos y como máximo 5000 entradas. Para
  un contenedor de 4 GB, 256 MB es un buen punto de partida para el presupuesto.
- [`maxLoggedBodyBytes`](#máximo-de-bytes-de-cuerpo-registrados-por-entrada) puede acortar los cuerpos guardados en memoria sin tocar
  el archivo; rompe la verificación sobre el contenido del cuerpo.
- El archivo contiene peticiones y respuestas enteras, credenciales incluidas: activa
  [`redactSecretsInLog`](#censurar-secretos-en-el-registro-de-eventos-y-el-panel), que enmascara el archivo igual que el panel,
  guarda el archivo en un volumen protegido y bórralo cuando termines.

## Configuración de escalabilidad

Hilos, conexiones y los límites que mantienen respondiendo a un servidor ocupado.

### Usar transporte nativo (Epoll)

El servidor usa siempre el poller nativo de la plataforma (epoll en Linux, kqueue en macOS). Este ajuste conserva un
efecto: `false` impide que el [tiempo límite de bloqueo de escritura de respuesta](#tiempo-límite-de-bloqueo-de-escritura-de-respuesta) en
Linux cuente el registro del kernel de bytes enviados como lectura del cliente. Se lee al arrancar, y un `false` se
nombra en la advertencia de arranque `JVM-only settings have no effect in mock-server: [...]`.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.useNativeTransport`
- **Variable de entorno:** `MOCKSERVER_USE_NATIVE_TRANSPORT`

### Profundidad de la cola de aceptación TCP (SO_BACKLOG)

Cuántas conexiones puede retener el kernel, con el handshake hecho, hasta que el servidor las acepta. Importa cuando
muchos clientes se conectan a la vez: una prueba de carga que va subiendo, un pool que se rellena, una flota de
contenedores que arrancan juntos. El tráfico por conexiones keep-alive abiertas nunca la toca.

- **Tipo** entero, **valor predeterminado** `1024`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.soBacklog`
- **Variable de entorno:** `MOCKSERVER_SO_BACKLOG`

Una cola llena no rechaza una conexión: el kernel descarta el handshake y el cliente reintenta tras su primer tiempo de
espera, alrededor de un segundo en Linux. La señal es una latencia mediana que salta a cerca de un segundo **sin
errores**. Cuando la veas, sube esto primero, junto con el tope del sistema operativo, que baja en silencio el valor que
fijaste:

- Linux: `sysctl -w net.core.somaxconn=16384` (a menudo 4096 por defecto)
- Docker: `docker run --sysctl net.core.somaxconn=16384 ...`; un contenedor tiene su propio valor, así que el del host no
  basta
- macOS: `sysctl -w kern.ipc.somaxconn=16384`

Súbelo cuando hayas medido descartes en la cola, no por costumbre: el valor predeterminado es contrapresión, y una cola
más profunda admite conexiones que el servidor quizá no pueda atender, de modo que un servidor lento se vuelve uno
atascado.

### Tiempo límite de conexión inactiva

Cierra una conexión de cliente que ha estado inactiva este número de milisegundos. Una conexión abierta cuesta memoria
aunque esté en silencio, unos 4 KB de memoria de socket del kernel más el propio estado del servidor, así que los
clientes que abren conexiones keep-alive y nunca las cierran pueden llenar poco a poco un contenedor. `0` no las cierra
nunca. Un cambio se aplica a las conexiones aceptadas después.

- **Tipo** entero (milisegundos), **valor predeterminado** `300000` (5 minutos)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.inboundConnectionIdleTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS`

Inactiva significa que no se ha leído ni escrito nada durante todo el tiempo límite y que no hay nada en curso. El
tiempo límite nunca cierra una conexión que esté:

- esperando una respuesta: un retraso, un reenvío lento, una petición retenida en un punto de interrupción;
- transmitiendo una respuesta en streaming (server-sent events, chunked o streaming gRPC), por largas que sean las
  pausas;
- llevando un stream HTTP/2 abierto;
- un WebSocket, o una conexión con proxy en bruto (no HTTP).

Un túnel `CONNECT` o SOCKS se cierra, junto con la conexión interna propia del servidor para él, cuando no ha pasado
nada por él durante el tiempo límite y ninguna petición enviada por él espera su respuesta; uno con una subida en curso,
una respuesta retrasada o en streaming o un stream HTTP/2 abierto sigue abierto.

Algunas conexiones cuentan como inactivas aunque una expectativa respondiera por ellas:

- **Una acción `error` que mantiene la conexión abierta** no espera nada una vez enviados sus bytes, así que la conexión
  (o el túnel por el que llegó) se cierra cuando pasa el tiempo límite.
- **Una respuesta `1xx` distinta de `101`** (`102`, `103`) es todo lo que envía su expectativa. Con HTTP/1.1 la conexión
  se cierra cuando pasa el tiempo límite. Con HTTP/2 el servidor envía el `1xx` y luego reinicia el stream
  (`RST_STREAM`, `NO_ERROR`), de modo que la petición del cliente falla de inmediato. Con HTTP/3 envía el `1xx` (`101`
  también, ya que HTTP/3 no tiene upgrade) sin cuerpo ni trailers, y luego reinicia el stream con `H3_NO_ERROR`; puede
  que el cliente no vea antes el `1xx`. Con HTTP/2 y HTTP/3 el primer uso de cada una de estas expectativas registra una
  advertencia.

**Peticiones HTTP/1.1 con pipelining.** Las peticiones con pipelining de una conexión se responden siempre en el orden
en que llegaron: el servidor atiende una petición de una conexión cada vez, de modo que tardan la suma de sus retrasos y
no el mayor, y una petición en cola tras un punto de interrupción o un stream no se registra hasta su turno. La
propiedad `http1PipeliningInOrder`, que antes lo desactivaba, se eliminó en 9.3.0; una configuración que aún la
establece se ignora, con una advertencia al arrancar. Una petición en cola tras una respuesta que aún se está produciendo
no espera por su propia cuenta. Si esa
respuesta no avanza en absoluto, ningún byte escrito ni evento de stream, durante el tiempo límite, la conexión se
cierra, para que una respuesta perdida no pueda retener la cola para siempre. Esto también corta un retraso deliberado
largo o un punto de interrupción, o una pausa de stream mayor que el tiempo límite, cuando hay otra petición en cola
detrás: sube el tiempo límite si dependes de ambos. Con el tiempo límite en `0` esas conexiones siguen abiertas, y el
servidor registra una advertencia por conexión tras 5 minutos sin avance.

Los clientes HTTP habituales (los de Java, OkHttp, Apache, Python, Node, Go) notan que una conexión inactiva se ha
cerrado y abren una nueva. En raras ocasiones, una petición enviada justo en el momento del cierre falla y necesita un
reintento, como con cualquier servidor que cierra conexiones inactivas.

### Máximo de conexiones abiertas

El mayor número de conexiones de cliente que el servidor mantiene abiertas a la vez. En el límite, una conexión nueva se
cierra de inmediato (el cliente ve un reinicio, no un cuelgue), se registra una advertencia como máximo cada 10
segundos, y `mock_server_inbound_connections_rejected_total` la cuenta. Se lee para cada conexión nueva, así que puede
cambiar mientras el servidor se ejecuta. `0` significa sin límite.

- **Tipo** entero, **valor predeterminado** `0` (sin límite)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxInboundConnections`
- **Variable de entorno:** `MOCKSERVER_MAX_INBOUND_CONNECTIONS`

Úsalo como techo de la memoria de conexiones en un contenedor pequeño, por ejemplo cuando muchos clientes de una prueba
de carga mantienen cada uno un pool de conexiones; `mock_server_inbound_connections_open` ayuda a elegir el valor. Un
túnel `CONNECT` o SOCKS ocupa dos conexiones, la del cliente y la interna propia del servidor; si se rechaza la segunda,
el cliente recibe `502`. Las conexiones HTTP/3 no se cuentan. La propia petición de calentamiento del servidor
([`startupWarmup`](#calentamiento-al-arrancar)) mantiene una conexión unos segundos tras el arranque: tenlo en cuenta con un límite
muy pequeño.

### Tiempo límite de bloqueo de escritura de respuesta

Abandona una respuesta cuyo cliente ha dejado de leerla: cuando unos bytes han esperado este número de milisegundos y el
cliente no tomó ninguno, la respuesta termina incompleta, se registra una advertencia y
`mock_server_response_write_stalls_total` la cuenta ([Observabilidad](observability.md)). De lo contrario, una prueba
colgada, un depurador en pausa o un consumidor que dejó de leer un stream retendrían los datos en espera mientras su
conexión siga abierta: una respuesta entera, o en un reenvío en streaming hasta
[`maxResponseBodySize`](#tamaño-máximo-del-cuerpo-de-respuesta-ascendente) y una conexión ascendente abierta. `0` no abandona nunca.
Un cambio se aplica a las conexiones aceptadas después.

- **Tipo** entero (milisegundos), **valor predeterminado** `60000` (1 minuto)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.responseWriteStallTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS`

Qué termina:

- **HTTP/1.1:** la conexión, o el túnel por el que llegó.
- **HTTP/2** (también dentro de un túnel) **y HTTP/3:** solo se reinicia ese stream; los demás siguen. A un cliente
  HTTP/2 que deja de leer toda la conexión se le cierra la conexión.
- **Un reenvío en streaming:** también se cierra su conexión ascendente.

En HTTP/2, un stream que esperaba solo la ventana de control de flujo retenida por el stream bloqueado no se reinicia
con él, y recibe otro periodo para recibir la ventana una vez reiniciado el stream bloqueado; las tramas de control de
flujo que no dejan pasar datos (un `WINDOW_UPDATE` mientras la ventana de la conexión está agotada, un tamaño de ventana
inicial cambiado) no cuentan como lectura. En HTTP/3, un stream privado del crédito de control de flujo de la conexión
por streams bloqueados recibe igualmente otro periodo.

Un cliente que toma parte de la respuesta al menos una vez por periodo nunca es cortado, ni tampoco uno que espera una
respuesta retrasada o lenta, ya que nada lo espera. Un WebSocket cuyo cliente deja de leer se trata del mismo modo. El
kernel envía a un lector lento en ráfagas, a veces con segundos de separación: mantén el tiempo límite muy por encima
de unos pocos segundos.

### Número de hilos del bucle de eventos

El número de hilos de trabajo que ejecutan todo: aceptar y leer peticiones, coincidencia, acciones, reenvío, el plano de
control y el cliente WebSocket. Se lee al arrancar.

-  **Tipo** entero, **valor predeterminado** `5` es lo que informa la configuración; sin fijar, el servidor arranca un
  trabajador por núcleo disponible
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.nioEventLoopThreadCount`
- **Variable de entorno:** `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT`

### Número de hilos del manejador de acciones

Dimensiona el pool que renderiza las plantillas de respuesta y de reenvío. Todas las demás acciones se ejecutan en los
[hilos de trabajo](#número-de-hilos-del-bucle-de-eventos). Fijarlo lo nombra en la advertencia de arranque
`JVM-only settings have no effect in mock-server: [...]`.

- **Tipo** entero, **valor predeterminado** el mayor entre 5 y el número de núcleos disponibles (`6` en una máquina de seis núcleos)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.actionHandlerThreadCount`
- **Variable de entorno:** `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT`

### Máximo de respuestas retrasadas pendientes

El mayor número de peticiones coincidentes que pueden esperar a la vez un retraso antes de enviar su respuesta: un
`delay` de respuesta o de reenvío, [`globalResponseDelayMillis`](#retraso-global-de-respuesta) o latencia de caos. Cada
petición en espera se guarda en memoria: 1000 peticiones por segundo contra un retraso de 10 segundos mantienen 10 000
en espera. Superado el límite, una petición se responde de inmediato con `503 Service Unavailable` y `Retry-After: 1`.
`0` quita el límite, lo cual no se aconseja.

-  **Tipo** entero, **valor predeterminado** según la memoria: el heap supuesto dividido entre 64 KB, como máximo `100000` (unos 8000 para un
  heap de 512 MB; `1000` cuando no se puede leer ningún límite de memoria)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxPendingDelayedResponses`
- **Variable de entorno:** `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES`

- Una petición rechazada de este modo ya había coincidido: cuenta para el `times` de la expectativa (una expectativa
  `once()` queda agotada), puede haber consumido una cuota de limitación de tasa y no tiene entrada de respuesta en el
  registro.
- Una respuesta reenviada que esperaba solo la latencia de caos se envía de inmediato sin ella, ya que el servicio
  ascendente ya fue llamado.
- Las acciones secundarias retrasadas (acciones posteriores, acciones secundarias, efectos laterales de pasos) tienen su
  propia cuota del mismo tamaño; superada, se omiten y se registran, nunca se responden con `503`.
- Las respuestas retrasadas de un mock WebSocket bidireccional tienen una tercera cuota del mismo tamaño, contada en
  mensajes. La respuesta a un mensaje entrante se envía entera o no se envía: cuando la cuota está llena, el WebSocket se
  cierra con `1013` (Try Again Later). Antes de eso, una conexión con más de 128 respuestas retrasadas en espera deja de
  leerse hasta que se vacíen, lo que ralentiza a un cliente rápido en lugar de hacerlo fallar.

Los rechazos registran un `WARN` como máximo cada 10 segundos y, con las [métricas](#activar-métricas) activadas, se
cuentan en `mock_server_overload_rejections` (`reason` es `delayed_responses`, `delay_skipped`, `side_actions` o
`websocket_replies`); `mock_server_pending_delayed_tasks` muestra cuántas están en espera.

### Máximo de acciones de plantilla en cola

El mayor número de plantillas de respuesta o de reenvío que pueden esperar a renderizarse. Las plantillas se renderizan
en su propio pool (hilos de [`actionHandlerThreadCount`](#número-de-hilos-del-manejador-de-acciones)), y cada petición en espera
se guarda en memoria. Superado el límite, una petición con plantilla se responde de inmediato con
`503 Service Unavailable` y `Retry-After: 1`; sigue contando como coincidencia y no tiene entrada de respuesta en el
registro. `0` quita el límite, lo cual no se aconseja.

-  **Tipo** entero, **valor predeterminado** según la memoria, como [`maxPendingDelayedResponses`](#máximo-de-respuestas-retrasadas-pendientes): como
  máximo `100000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxQueuedTemplateActions`
- **Variable de entorno:** `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS`

Los rechazos registran un `WARN` como máximo cada 10 segundos y se cuentan en
`mock_server_overload_rejections{reason="template_actions"}`; `mock_server_template_action_queued_tasks` es la longitud
de la cola. Si aparecen con una carga que esperas atender, simplifica la plantilla o añade hilos de renderizado antes de
subir el límite.

### Número de hilos del bucle de eventos del cliente

Se acepta por compatibilidad y no tiene efecto: el reenvío se ejecuta en los [hilos de
trabajo](#número-de-hilos-del-bucle-de-eventos). Fijarlo lo nombra en la advertencia de arranque
`JVM-only settings have no effect in mock-server: [...]`.

- **Tipo** entero, **valor predeterminado** `5`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clientNioEventLoopThreadCount`
- **Variable de entorno:** `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT`

### Número de hilos del bucle de eventos del cliente WebSocket

Se acepta por compatibilidad y no tiene efecto en el servidor: su cliente WebSocket se ejecuta en los [hilos de
trabajo](#número-de-hilos-del-bucle-de-eventos). El cliente Java lee la misma propiedad para los hilos que responden a sus
callbacks de método y de cierre. Fijarlo lo nombra en la advertencia de arranque.

- **Tipo** entero, **valor predeterminado** `5`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.webSocketClientEventLoopThreadCount`
- **Variable de entorno:** `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT`

### Tiempo límite futuro máximo en milisegundos

La mayor duración que puede tener cualquier espera: una respuesta de un callback WebSocket y cada reenvío, digan lo que
digan [`maxSocketTimeout`](#tiempo-límite-máximo-de-socket-en-milisegundos) y
[`socketConnectionTimeout`](#tiempo-límite-máximo-de-conexión-de-socket-en-milisegundos). El primer límite que se alcance termina la
espera, así que para esperar más de 90 segundos un reenvío, sube también este.

- **Tipo** entero (milisegundos), **valor predeterminado** `90000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxFutureTimeout`
- **Variable de entorno:** `MOCKSERVER_MAX_FUTURE_TIMEOUT`
- **Tipo** entero (milisegundos), **valor predeterminado** `90000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxFutureTimeoutInMillis`
- **Variable de entorno:** `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS`

Los dos nombres son un solo ajuste; el segundo es el nombre en la API de Java (`Configuration.maxFutureTimeoutInMillis()`)
y en el JSON de configuración.

### Los comparadores de petición fallan rápido

Un comparador de petición se detiene en el primer campo que no coincide. Fíjalo en `false` mientras depuras una
discrepancia: cada evento de registro `didn't match` lista entonces todos los campos, coincidan o no
([Solución de problemas de coincidencia](troubleshooting-matching.md)). La búsqueda de la coincidencia más cercana también
compara todos los campos de cada expectativa: la más cercana es la que tiene menos campos distintos, y su pista nombra un campo
con `+N more field(s) differ`. `debugMismatch` y `explainUnmatched` los listan todos.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.matchersFailFast`
- **Variable de entorno:** `MOCKSERVER_MATCHERS_FAIL_FAST`

### Umbral de activación del índice de candidatos (avanzado)

Un ajuste fino para conjuntos de expectativas muy grandes, y para benchmarks. Por debajo de este número de expectativas,
la coincidencia compara una petición con cada una por turno; a partir de este número, un índice de los métodos y rutas
literales acota primero la comparación. Los valores inferiores a `2` cuentan como `2`. Se lee cuando se construye un
comparador de petición, así que cambiarlo en un servidor en ejecución no hace nada; un valor en el archivo de
propiedades o en el entorno se informa como ignorado, con la forma `-D` que hay que usar.

- **Tipo** entero, **valor predeterminado** `64`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.candidateIndexThreshold`
- **Variable de entorno:** none: read only as a system property

### Tamaño máximo del cuerpo de una conversación LLM

El cuerpo de petición más grande, en bytes, que los comparadores de conversación de un mock LLM
(`whenLatestMessageContains`, `whenContainsToolResultFor` y los demás) analizan para leer el historial de mensajes. Un
cuerpo mayor los omite y cuenta como no coincidente con ellos; el estado del escenario no se toca. Los valores fuera del
rango de 16 KiB a 64 MiB se llevan al límite más cercano cada vez que se leen, con una entrada `INFO` que nombra el
valor usado.

- **Tipo** entero (bytes), **valor predeterminado** `1048576` (1 MiB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxLlmConversationBodySize`
- **Variable de entorno:** `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE`

Súbelo cuando las conversaciones lleven resultados de herramientas muy grandes o historiales largos; bájalo para acotar
la memoria que puede ocupar una coincidencia.

### Etiquetas de métricas de generación de carga

Los nombres de etiqueta personalizados, separados por comas, que el `withLabels(...)` de un [escenario de
carga](load-injection.md) puede añadir a las series de Prometheus `mock_server_load_*`. Prometheus fija los nombres de
etiqueta de una serie cuando se registra, así que solo los nombres listados aquí aparecen allí; las demás etiquetas
personalizadas se dejan fuera de Prometheus y se siguen enviando como atributos de OpenTelemetry. Fíjalo al arrancar con
las etiquetas que usan tus escenarios, como `env,region,team`.

-  **Tipo** lista de nombres, **valor predeterminado** vacío: las series llevan solo `scenario`, `run_id`, `step`, `route`, `method` y
  `status_class`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.loadGenerationMetricLabels`
- **Variable de entorno:** `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS`

[Observabilidad y métricas](load-injection.md) enumera las series.

### Retraso de conexión

Espera este número de milisegundos tras aceptar una conexión TCP antes de leer de ella, para mostrar a un cliente un
establecimiento de conexión lento: su tiempo de conexión, su pool bajo latencia.

- **Tipo** entero (milisegundos), **valor predeterminado** `0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.connectionDelayMillis`
- **Variable de entorno:** `MOCKSERVER_CONNECTION_DELAY_MILLIS`

## Configuración de sockets

Dónde escucha el servidor y cuánto espera en un socket.

### Puerto del servidor

El puerto, o puertos separados por comas, en los que escucha el servidor. Un puerto sirve todo: HTTP y HTTPS, el plano
de control y el proxy de reenvío, transparente y binario. Cada puerto listado recibe su propio listener, así que
`1080,1081` puede servir mocks en uno y un proxy transparente en el otro. [Ejecutar el servidor](running.md) enumera
todas las formas de arrancarlo.

-  **Tipo** entero, o una lista separada por comas, **valor predeterminado** ninguno: `mock-server run` lo necesita; la imagen fija
  `SERVER_PORT=1080`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.serverPort`
- **Variable de entorno:** `MOCKSERVER_SERVER_PORT`

`-p 1080,1081` en la línea de comandos; el lanzador Java pasa los puertos dados a
`ClientAndServer.startClientAndServer(...)`. [Cómo se lee un valor](#cómo-se-lee-un-valor) da el orden de los orígenes
para este.

### Puerto HTTP/3 (QUIC)

El puerto UDP de un listener HTTP/3, junto a los puertos TCP; `0` significa ninguno. HTTP/3 es experimental
([HTTP/3](http3.md)). Mientras está activado, cada respuesta HTTP/1.1 y HTTP/2 lleva una cabecera `Alt-Svc` que dirige a
los clientes hacia él ([`http3AdvertiseAltSvc`](#anunciar-alt-svc-de-http3)). Escucha en
[`localBoundIP`](#ip-local-de-enlace-para-aceptar-conexiones-de-socket), o en todas las direcciones cuando está vacío.

- **Tipo** entero, **valor predeterminado** `0` (desactivado)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3Port`
- **Variable de entorno:** `MOCKSERVER_HTTP3_PORT`

Si el puerto no se puede enlazar, casi siempre porque se dio el mismo valor a otro servidor (forks de pruebas en
paralelo que comparten un archivo de propiedades), el servidor no arranca y dice en una línea qué puerto y por qué. Da a
cada servidor su propio puerto, o fíjalo solo donde se necesite HTTP/3.

### Tiempo máximo de inactividad de HTTP/3

Cierra una conexión QUIC tras este número de milisegundos sin tráfico. Súbelo para mantener conexiones HTTP/3 inactivas
de larga vida, como en server-sent events.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3MaxIdleTimeout`
- **Variable de entorno:** `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT`

### Datos máximos iniciales de HTTP/3

Cuántos bytes puede enviar un cliente por una conexión QUIC, todos los streams juntos, antes de necesitar más crédito de
control de flujo. Bájalo para imitar una conexión limitada, súbelo para cuerpos muy grandes.

- **Tipo** entero (bytes), **valor predeterminado** `10000000` (10 MB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3InitialMaxData`
- **Variable de entorno:** `MOCKSERVER_HTTP3_INITIAL_MAX_DATA`

### Datos máximos iniciales por stream de HTTP/3 (bidireccional)

El mismo crédito para un stream, local o remoto. Cada petición HTTP/3 es un stream, así que esto es cuánto de una
petición o respuesta puede estar en vuelo antes de que intervenga el control de flujo.

- **Tipo** entero (bytes), **valor predeterminado** `1000000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3InitialMaxStreamDataBidirectional`
- **Variable de entorno:** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL`

### Streams máximos iniciales de HTTP/3 (bidireccional)

Cuántos streams, y por tanto peticiones, pueden estar abiertos a la vez en una conexión QUIC.

- **Tipo** entero, **valor predeterminado** `100`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3InitialMaxStreamsBidirectional`
- **Variable de entorno:** `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL`

### Capacidad máxima de la tabla QPACK de HTTP/3

El tamaño de la tabla dinámica QPACK que comprime las cabeceras repetidas. `0` usa solo la tabla estática. Una tabla
mayor comprime mejor las cabeceras repetidas y cuesta memoria en cada conexión.

- **Tipo** entero (bytes), **valor predeterminado** `0` (solo la tabla estática)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3QpackMaxTableCapacity`
- **Variable de entorno:** `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY`

### Edad máxima de alt-svc de HTTP/3

El `ma` (max-age), en segundos, de la cabecera `Alt-Svc`: cuánto tiempo recuerda un cliente el puerto HTTP/3 antes de
volver a consultarlo. Se usa solo mientras `http3Port` está fijado y [`http3AdvertiseAltSvc`](#anunciar-alt-svc-de-http3)
está activado.

- **Tipo** entero (segundos), **valor predeterminado** `86400` (24 horas)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3AltSvcMaxAge`
- **Variable de entorno:** `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE`

### Anunciar alt-svc de HTTP/3

Añade la cabecera `Alt-Svc` del puerto HTTP/3 a las respuestas HTTP/1.1 y HTTP/2, de modo que los clientes capaces pasen
a QUIC y vuelvan atrás cuando falle. `false` mantiene HTTP/3 para los clientes que lo marcan directamente sin
anunciarlo.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3AdvertiseAltSvc`
- **Variable de entorno:** `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC`

### CONNECT-UDP (MASQUE) de HTTP/3 activado

Convierte el listener HTTP/3 en un relé CONNECT-UDP (MASQUE, RFC 9298): anuncia `SETTINGS_ENABLE_CONNECT_PROTOCOL`
(RFC 9220) y, para un `CONNECT` extendido con `:protocol=connect-udp`, abre un socket UDP hacia el destino y retransmite
datagramas en ambos sentidos. Las demás peticiones HTTP/3 no se ven afectadas.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3ConnectUdpEnabled`
- **Variable de entorno:** `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED`

> [!CAUTION]
> El relé alcanza cualquier host y puerto UDP que pueda alcanzar el servidor, incluidas las redes privadas, el loopback y
>  las direcciones de metadatos de la nube (`169.254.169.254`). Límitalo con
> [`http3ConnectUdpAllowedTargets`](#destinos-permitidos-de-connect-udp-masque-de-http3)
> o con [`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf), que aquí bloquea
> esos destinos igual que lo hace con las peticiones reenviadas, y nunca expongas un puerto con relé a clientes no
> confiables.

### Destinos permitidos de CONNECT-UDP (MASQUE) de HTTP/3

Los destinos que puede alcanzar el relé CONNECT-UDP, separados por comas, como `host` o `host:port` (un literal IPv6
entre corchetes: `[::1]:53`). La comparación es exacta y no distingue mayúsculas; una entrada sin puerto permite todos
los puertos. Una petición a cualquier otro destino recibe `403` y no se retransmite nada. Vacío permite todos los
destinos, sujetos aún a `forwardProxyBlockPrivateNetworks`.

- **Tipo** lista, **valor predeterminado** vacío: todos los destinos
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http3ConnectUdpAllowedTargets`
- **Variable de entorno:** `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS`

Por ejemplo `-Dmockserver.http3ConnectUdpAllowedTargets="dns.example.com:53,[::1]:9090"`.

### Tiempo límite máximo de socket en milisegundos

Cuánto espera un reenvío, en milisegundos, el primer byte de la respuesta del servicio ascendente, y cuánto espera una
actualización de WebSocket con proxy el handshake del servicio ascendente; pasado ese tiempo, el cliente recibe
`502 Bad Gateway` y se cierra la conexión ascendente. Toda espera está además limitada por
[`maxFutureTimeout`](#tiempo-límite-futuro-máximo-en-milisegundos), 90 segundos por defecto, así que para esperar más sube ambos:
un LLM de razonamiento puede tardar minutos antes de su primer token. `0` desactiva este tiempo límite, y un reenvío
detenido termina entonces con `502` en `maxFutureTimeout`.

- **Tipo** entero (milisegundos), **valor predeterminado** `20000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxSocketTimeout`
- **Variable de entorno:** `MOCKSERVER_MAX_SOCKET_TIMEOUT`
- **Tipo** entero (milisegundos), **valor predeterminado** `20000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxSocketTimeoutInMillis`
- **Variable de entorno:** `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS`

Los dos nombres son un solo ajuste; el segundo es el de la API de Java y el del JSON de configuración.

### Tiempo límite máximo de conexión de socket en milisegundos

Cuánto tiempo, en milisegundos, permite el servidor para abrir una conexión, incluido su handshake TLS: HTTPS entrante y
túneles `CONNECT` que el servidor termina, y TLS saliente hacia un servicio ascendente cuando reenvía tráfico HTTP,
binario o WebSocket (`wss`). Un handshake entrante lo recibe dos veces, una para recibir el ClientHello del cliente y
generar un certificado para él y otra para el resto, de modo que un cliente puede mantener un handshake abierto como
máximo el doble del valor. Bájalo frente a clientes lentos u hostiles. Para un handshake entrante, `0` o menos significa
10 segundos.

- **Tipo** entero (milisegundos), **valor predeterminado** `20000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.socketConnectionTimeout`
- **Variable de entorno:** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT`
- **Tipo** entero (milisegundos), **valor predeterminado** `20000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.socketConnectionTimeoutInMillis`
- **Variable de entorno:** `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS`

Los dos nombres son un solo ajuste; el segundo es el de la API de Java y el del JSON de configuración.

### Cerrar siempre la conexión de socket tras la respuesta

Cierra la conexión tras cada respuesta. De lo contrario, una conexión se cierra solo cuando la petición lo pide
(`Connection: close`).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.alwaysCloseSocketConnections`
- **Variable de entorno:** `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS`

### IP local de enlace para aceptar conexiones de socket

La dirección local a la que se enlazan todos los listeners: los puertos HTTP(S), el [puerto DNS](#puerto-dns) y el
[puerto HTTP/3](#puerto-http3-quic). `127.0.0.1` mantiene el servidor fuera de la red. Vacío enlaza todas las
direcciones, como hace `0.0.0.0`.

- **Tipo** cadena (dirección IP), **valor predeterminado** vacío: todas las direcciones
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.localBoundIP`
- **Variable de entorno:** `MOCKSERVER_LOCAL_BOUND_IP`

Está previsto que el valor predeterminado pase a ser `127.0.0.1` en una futura versión mayor. Hasta que lo fijes, el
servidor registra al arrancar una advertencia que lo dice; fíjalo a cualquiera de los dos valores para conservar el
comportamiento que quieres y silenciar la advertencia. En un contenedor, o dondequiera que otras máquinas deban llegar al
servidor, fija `MOCKSERVER_LOCAL_BOUND_IP=0.0.0.0`.

## Configuración del análisis de peticiones HTTP

Cómo lee el servidor las peticiones, cuánto acepta y qué hace con una que no coincide con nada.

### Coincidir con mayúsculas y minúsculas exactas

Por defecto el método, la ruta y un cuerpo regex coinciden sea cual sea su capitalización, así que una expectativa para
`/Inventory` coincide con una petición a `/inventory`. Con esto activado coinciden solo en la misma capitalización, y lo
mismo la frase de motivo en una verificación de respuesta. Un cuerpo de cadena simple siempre coincide distinguiendo
mayúsculas. Los nombres y valores de las cabeceras, las cookies y los parámetros de consulta coinciden siempre sea cual
sea su capitalización.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.matchExactCase`
- **Variable de entorno:** `MOCKSERVER_MATCH_EXACT_CASE`

### Longitud máxima de la línea inicial de una petición HTTP

La línea de petición HTTP/1.1 más larga, en bytes: el método, la URL con su consulta y el protocolo. Una más larga se
responde `414 Request-URI Too Long`, se cierra la conexión y no se compara nada. También acota cada línea de tamaño de
fragmento de un cuerpo de petición chunked; sea cual sea el valor, una línea de tamaño de fragmento con más de 8 KiB en
espera se responde `400` y se cierra la conexión. HTTP/2 y HTTP/3 cuentan la URL junto con las cabeceras, frente a
[`maxHeaderSize`](#tamaño-máximo-de-las-cabeceras-de-una-petición-http).

- **Tipo** entero (bytes), **valor predeterminado** `65536` (64 KB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxInitialLineLength`
- **Variable de entorno:** `MOCKSERVER_MAX_INITIAL_LINE_LENGTH`

`2147483647` quita el límite y permite que un cliente que nunca termina su línea retenga memoria; `0` o menos cuenta como
`1`. Los servidores web y los balanceadores de carga suelen aceptar de 8 a 16 KB. Está previsto que el valor
predeterminado pase a ser `8192` en una futura versión mayor; hasta que lo fijes, el servidor registra al arrancar una
advertencia que lo dice.

### Tamaño máximo de las cabeceras de una petición HTTP

El mayor tamaño total de las cabeceras de una petición, en bytes, sobre HTTP/1.1, HTTP/2 y HTTP/3. Una petición mayor se
rechaza y no se compara nada:

- **HTTP/1.1:** `431 Request Header Fields Too Large`, y se cierra la conexión.
- **HTTP/2:** `431` en ese stream, que luego se reinicia; las demás peticiones siguen. Las cabeceras que superan en más
  de una cuarta parte el límite tal como se enviaron (comprimidas) cierran la conexión.
- **HTTP/3:** se cierra la conexión con `H3_EXCESSIVE_LOAD`, sin `431`.

- **Tipo** entero (bytes), **valor predeterminado** `262144` (256 KB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxHeaderSize`
- **Variable de entorno:** `MOCKSERVER_MAX_HEADER_SIZE`

- HTTP/2 y HTTP/3 cuentan el nombre y el valor de cada cabecera más 32 bytes, tras la descompresión, con el método, el
  host y la URL entre ellas; una URL larga o muchas cabeceras pequeñas alcanzan antes el límite allí. El servidor indica
  el límite a esos clientes al conectarse, y algunos no enviarán una petición mayor.
- Sus trailers están limitados como sus cabeceras: con HTTP/2 se reinicia el stream (a través de un túnel, tras un `431`
  si no ha empezado ninguna respuesta), con HTTP/3 se cierra la conexión con `H3_EXCESSIVE_LOAD`. Los trailers tras un
  cuerpo chunked de HTTP/1.1 también están limitados; sea cual sea el valor, más de 8 KiB de trailers en espera se
  responde `400` y se cierra la conexión.
- También acota lo que el servidor lee de un servicio ascendente al reenviar: las cabeceras y trailers de la respuesta
  con HTTP/1.1 y HTTP/2, la respuesta de un proxy ascendente a `CONNECT`
  ([`forwardHttpsProxy`](#proxy-https-para-peticiones-reenviadas)) y la respuesta al handshake de un WebSocket con proxy.
  Superado, el cliente recibe `502` con el motivo como cuerpo (como
  `upstream response headers are larger than maxHeaderSize (262144 bytes)`), registrado una vez con `WARN`. Las
  respuestas simuladas no tienen límite.
- Una petición que el servidor acepta se reenvía aunque el servicio ascendente permita menos, y se transmite la
  respuesta del servicio ascendente (normalmente `431`).

`2147483647` quita el límite; `0` o menos cuenta como `1`. Los servidores web y los balanceadores de carga suelen aceptar
de 8 a 64 KB. `8192` limita las cabeceras a 8 KB en todos los protocolos. Está previsto que el valor predeterminado pase
a ser `16384` en una futura versión mayor; hasta que lo fijes, el servidor registra al arrancar una advertencia que lo
dice.

### Tamaño máximo de fragmento de una petición HTTP

El mayor trozo de un cuerpo que el decodificador HTTP/1.1 entrega de una vez, en bytes; no limita el tamaño del cuerpo.

- **Tipo** entero (bytes), **valor predeterminado** `2147483647`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxChunkSize`
- **Variable de entorno:** `MOCKSERVER_MAX_CHUNK_SIZE`

Está previsto que el valor predeterminado pase a ser `16384` en una futura versión mayor; hasta que lo fijes, el
servidor registra al arrancar una advertencia que lo dice.

### Tamaño máximo del cuerpo de una petición entrante

El mayor cuerpo de petición que acepta el servidor, en bytes, sobre HTTP/1.1 y HTTP/2; protege al servidor de un cliente
que sube datos sin fin. Una petición mayor recibe `413 Payload Too Large` con HTTP/1.1 y un stream reiniciado con
HTTP/2. Cuando la conexión se cierra tras el `413` (la petición lo pidió, o su cuerpo había empezado), el servidor lee y
descarta el resto durante hasta 5 segundos, de modo que un cliente que envía todo su cuerpo antes de leer ve el `413` y
no un reinicio.

- **Tipo** entero (bytes), **valor predeterminado** `10485760` (10 MiB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxRequestBodySize`
- **Variable de entorno:** `MOCKSERVER_MAX_REQUEST_BODY_SIZE`

- A través de un túnel `CONNECT` también acota cuánto de una respuesta en streaming, descomprimida, puede esperar al
  cliente; superado, el stream se detiene y el cliente recibe una respuesta incompleta.
- Con [`binaryMessageFraming`](#delimitación-de-mensajes-binarios) nombrando un protocolo, es el mayor mensaje binario que retiene
  el servidor mientras llega el resto; una conexión que declara uno más largo se cierra.
- `0` o menos cuenta como `1`: nunca significa «sin límite». Súbelo solo para simular subidas grandes; muchas subidas
  grandes a la vez ocupan memoria.

### Tamaño máximo de mensaje gRPC

El mayor mensaje gRPC decodificado individual, en bytes. Un mensaje de petición mayor se responde con `grpc-status: 8`
(`RESOURCE_EXHAUSTED`), el estado que usa gRPC para un mensaje demasiado grande. El límite se mantiene durante la
descompresión, de modo que un mensaje comprimido pequeño no puede crecer más allá de él. Se aplica a cada mensaje,
mientras que [`maxRequestBodySize`](#tamaño-máximo-del-cuerpo-de-una-petición-entrante) acota el cuerpo entero, que puede llevar varios
mensajes.

- **Tipo** entero (bytes), **valor predeterminado** `4194304` (4 MiB, como los servidores propios de gRPC)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxGrpcMessageSize`
- **Variable de entorno:** `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE`

### Tamaño máximo del cuerpo de respuesta ascendente

El mayor cuerpo de respuesta que acepta el servidor de un servicio ascendente al reenviar o hacer de proxy, en bytes.

- **Tipo** entero (bytes), **valor predeterminado** `52428800` (50 MiB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxResponseBodySize`
- **Variable de entorno:** `MOCKSERVER_MAX_RESPONSE_BODY_SIZE`

Una respuesta en streaming (`text/event-stream` y similares) pasa al cliente según llega, así que su tamaño total no
está limitado; esto acota cuánto de ella, descomprimida, puede esperar a un cliente más lento que el servicio
ascendente. El servidor lee más del servicio ascendente solo cuando el cliente ha tomado casi todo lo que espera, de
modo que un cliente lento frena al servicio ascendente; solo se detiene una respuesta que se descomprime hasta casi el
límite en una lectura, como una bomba de compresión, y el cliente recibe una respuesta incompleta. La espera de un
cliente lento no cuenta para [`streamIdleTimeoutSeconds`](#tiempo-límite-de-inactividad-de-una-respuesta-en-streaming). Una respuesta en streaming
con una codificación que el servidor no descomprime (una lista de codificaciones, por ejemplo) pasa aún codificada. `0`
o menos cuenta como `1`.

### Tiempo límite de coincidencia de regex

El mayor tiempo que puede ejecutarse una expresión regular al comparar, en milisegundos. Un patrón que se desboca, como
`(a+)+b` sobre una entrada larga, cuenta como no coincidente y registra un `WARN`, de modo que ni una expectativa ni una
petición pueden bloquear el servidor. `0` o menos desactiva la protección.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.regexMatchingTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS`

La protección ejecuta cada regex en un ejecutor compartido y espera por él, una cesión por regex, por comparador, por
petición. `0` las ejecuta en línea, lo que es medible más rápido para comparadores con muchas regex, pero solo es seguro
cuando los patrones y las entradas son de confianza: un patrón desbocado bloquea entonces un hilo de trabajo. No hay
interruptor por patrón, ya que incluso un patrón corto puede desbocarse.

### Tiempo límite de coincidencia de XPath

El mayor tiempo que puede ejecutarse una expresión XPath contra un cuerpo XML al comparar, en milisegundos. Superado, el
comparador cuenta como no coincidente y se registra un `WARN`. `0` o menos desactiva la protección.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.xpathMatchingTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS`

### Comparadores de cuerpo JSON personalizados

El nombre de clase de un proveedor de comparadores JsonUnit personalizados (para los marcadores `${json-unit.matches:name}`
en un cuerpo JSON). El servidor no carga clases Java, así que el ajuste se acepta y no hace nada: los cuerpos JSON usan
los marcadores integrados de JsonUnit. Se define solo al arrancar: `PUT /mockserver/configuration` y `updateConfiguration` del cliente lo dejan sin cambios y registran un aviso; el valor sigue legible en `GET /mockserver/configuration`.

- **Tipo** cadena (nombre de clase), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.customJsonUnitMatchersClass`
- **Variable de entorno:** `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS`

### Resolución remota de \$ref en JSON Schema

Permite que un comparador de cuerpo JSON Schema obtenga un `$ref` remoto (`http`, `https`, `file`, `jar`). Está
desactivado porque un esquema con `"$ref": "https://attacker.example/evil.json"` haría que el servidor enviara una
petición cada vez que se compara una petición con él (server-side request forgery). Las definiciones en línea y las
referencias locales `#/...` funcionan en ambos casos. Actívalo solo cuando controles cada `$ref`.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.jsonSchemaAllowRemoteRefs`
- **Variable de entorno:** none: read only as a system property

Se lee solo como propiedad del sistema, `-Dmockserver.jsonSchemaAllowRemoteRefs=true`; en el archivo de propiedades o en
el entorno se informa como ignorado.

### Adjuntar el diagnóstico de discrepancia a la respuesta sin coincidencia

Cuando nada coincide con una petición, su `404` lleva el diagnóstico completo de la coincidencia más cercana: una
cabecera `x-mockserver-closest-match` y un cuerpo JSON que nombra la expectativa que más se acercó y cada campo que
difirió. Úsalo mientras depuras; muestra el contenido de las expectativas a quien envió la petición.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.attachMismatchDiagnosticToResponse`
- **Variable de entorno:** `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE`

Es independiente de la [pista de la coincidencia más cercana](#pista-de-la-coincidencia-más-cercana-en-la-respuesta-sin-coincidencia): con ambas
activadas, el `404` lleva ambas cabeceras.

### Pista de la coincidencia más cercana en la respuesta sin coincidencia

Cuando nada coincide con una petición, su `404` lleva una cabecera `x-mockserver-closest-match-hint` que nombra la
expectativa más cercana y el primer campo que difirió, de modo que la propia respuesta dice por qué no coincidió un
mock. La cabecera tiene longitud acotada y no añade cuerpo, así que muestra poco de las expectativas.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.closestMatchHintEnabled`
- **Variable de entorno:** `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED`

Con una expectativa para el artículo 42 del servicio de inventario:

```json expectation
{
  "id": "inventory-42",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" }
}
```

una petición del artículo 41 recibe `404` y la pista dice por qué:

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

La búsqueda está acotada para que una avalancha de peticiones sin coincidencia siga siendo barata: comprueba como máximo
las primeras 1000 expectativas, en el orden en que se sirven, y recuerda su respuesta para cada método y ruta hasta que
cambian las expectativas. Con más expectativas, la pista termina con `; only the first 1000 expectations were checked`,
y el cuerpo del diagnóstico lleva `"truncated": true` y `expectationsChecked`. Desactiva la pista cuando una prueba
afirme un `404` sin coincidencia byte a byte.

### Directorio de archivos estáticos

Un directorio desde el que el servidor sirve archivos cuando una petición `GET` o `HEAD` no coincide con ninguna
expectativa y no se le hace proxy: `/assets/site.css` se responde con `assets/site.css` del directorio, con su
`Content-Type` según la extensión (`application/octet-stream` cuando es desconocida), y una ruta que termina en `/`
recibe el `index.html` de la carpeta. Un `HEAD` recibe las cabeceras y el `Content-Length`, sin el cuerpo.

- **Tipo** cadena (directorio), **valor predeterminado** vacío: desactivado
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.staticFilesDirectory`
- **Variable de entorno:** `MOCKSERVER_STATIC_FILES_DIRECTORY`

- Las expectativas van siempre primero. Un archivo que falta, una carpeta, otro método, una ruta bajo `/mockserver/` o
  un archivo de más de 50 MiB reciben el `404` habitual.
- Los archivos se leen en un pequeño pool propio, compartido con los cuerpos de respuesta `FILE`, de modo que las
  lecturas lentas no retienen nada más. Con más de 1000 lecturas en espera, las siguientes peticiones reciben
  `503 Service Unavailable` con `Retry-After: 1`, registrado como máximo cada 10 segundos y contado como
  `mock_server_overload_rejections{reason="static_files"}`.
- La petición elige el archivo, así que solo se sirven rutas simples dentro del directorio: se rechazan las rutas con
  `..`, separadores codificados o doblemente codificados, barras invertidas, letras de unidad o caracteres de control,
  igual que los nombres ocultos (`.env`, `.git`) y los enlaces simbólicos que llevan fuera. Las carpetas nunca se listan.
  Apúntalo solo a archivos que pueda leer cualquiera que alcance el servidor.
- Se fija antes del arranque: `PUT /mockserver/configuration` lo ignora con una advertencia. Un directorio que falta al
  arrancar registra una advertencia, y las peticiones sin coincidencia reciben `404`.

### Bloquear el reenvío a redes privadas (protección contra SSRF)

Se niega a enviar peticiones a direcciones de loopback, de enlace local, privadas RFC 1918, locales únicas IPv6, de NAT
de grado de operador (`100.64.0.0/10`, usada por Tailscale) y de metadatos de la nube (`169.254.169.254`), de modo que
quien pueda crear expectativas no pueda alcanzar sistemas internos a través del servidor (server-side request forgery).
Una petición HTTP rechazada recibe `502 Bad Gateway`, una conexión binaria o WebSocket rechazada se cierra, y una
advertencia nombra la dirección.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyBlockPrivateNetworks`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS`

Se aplica a todo lo que envía el servidor:

- cada acción de reenvío: `httpForward`, plantillas de reenvío, reenvíos con alternativa, reenvíos con validación,
  peticiones reenviadas sobrescritas, callbacks de reenvío de clase y de objeto;
- las peticiones sin coincidencia a las que hace proxy, ya sea al destino que nombró el cliente, a
  [`proxyRemoteHost`](#host-remoto-del-proxy) o a un destino de [`proxyPass`](#asignaciones-de-proxypass); el reenvío binario; el
  proxy de WebSocket; el [relé CONNECT-UDP](#connect-udp-masque-de-http3-activado);
- los webhooks anteriores a la acción, posteriores a la acción y de paso (no se envían; un webhook bloqueante con
  `FAIL_FAST` hace que la respuesta sea `502`, con `BEST_EFFORT` la respuesta sigue adelante);
- las peticiones de escenarios de carga (no se envían, se cuentan como fallidas con el tipo de error `blocked`, una
  advertencia por ejecución);
- los webhooks de alerta de deriva ([`driftAlertWebhookUrl`](#detección-de-deriva));
-  las herramientas MCP que llaman a un servicio que nombras (`run_contract_test`, `run_resiliency_test`,
  `run_mcp_contract_test`), que entonces devuelven un error que nombra la dirección y no siguen redirecciones;
- la descarga de una especificación OpenAPI desde una URL, sus `$ref` remotos y cada redirección en el camino; una
  descarga rechazada hace fallar la especificación con un mensaje que nombra la dirección. Cada servidor aplica su
  propio valor a las especificaciones que carga.

Los proxies ascendentes por los que envía el servidor ([`forwardHttpProxy`](#proxy-http-para-peticiones-reenviadas) y los
demás) no se comprueban; sí el destino que hay detrás. A través de `forwardHttpsProxy` o `forwardSocksProxy` el nombre
del destino se sigue resolviendo donde se ejecuta el servidor, así que un nombre que no puede resolver se rechaza; a
través de `forwardHttpProxy` también se comprueba la cabecera `Host`. Sin un proxy ascendente, el servidor se conecta a
la misma dirección que comprobó, de modo que un nombre cuya respuesta DNS cambia entre medias (DNS rebinding) no puede
alcanzar una dirección bloqueada. También se comprueban los destinos que configuras, como `proxyRemoteHost`: no lo
actives si el propio servidor debe hacer proxy a una dirección privada.

Una petición sin coincidencia cuyo `Host` nombra al servidor con un nombre que no conoce como propio, como un nombre de
servicio de Compose o de Kubernetes, se toma como una petición a la que hacer proxy, y con esto activado recibe `502` y
una advertencia, ya que el nombre se resuelve a una dirección privada. Añade el nombre a
[`noProxyHosts`](#hosts-que-omiten-el-proxy), o fija
[`attemptToProxyIfNoMatchingExpectation`](#intentar-hacer-proxy-de-la-petición-si-no-hay-expectativa-coincidente) en `false` cuando el
servidor no sea un proxy, para recibir `404`.

Se fija al arrancar: `PUT /mockserver/configuration` ignora un valor distinto con una advertencia, de modo que quien
llama a la API no pueda desactivarlo. Está desactivado por defecto porque un mock suele sustituir a servicios en
localhost, en una red de Docker o en direcciones de servicios de Kubernetes; actívalo donde llamantes no confiables
puedan crear expectativas. Está previsto que el valor predeterminado pase a ser `true` en una futura versión mayor; hasta
que lo fijes, el servidor registra al arrancar una advertencia que lo dice, así que fija `false` si reenvías a esas
direcciones.

### Hosts a los que se permite el reenvío

Los únicos hosts a los que puede enviar peticiones el servidor. Un reenvío, una petición con proxy, una petición
reproducida o un webhook a cualquier otro host se rechaza como lo rechaza
[`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf), dondequiera que se aplique,
incluidas las descargas de OpenAPI por URL (una especificación de un archivo o del class path no se ve afectada).

- **Tipo** lista, **valor predeterminado** vacío: todos los hosts
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyAllowedHosts`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS`

Una lista separada por comas de:

- nombres de host, como `api.example.com`, comparados exactamente, ignorando mayúsculas y un punto final;
- dominios, `*.example.com` o `.example.com`, que coinciden con `example.com` y con todos los nombres bajo él;
- direcciones IP, como `203.0.113.7`, y bloques CIDR, como `10.0.0.0/8` o `fd00::/8`, comparados con un destino dado
  como dirección y con la dirección a la que se resuelve un nombre. Una dirección IPv4 escrita como IPv6
  (`::ffff:10.1.2.3`, `::10.1.2.3`) coincide como IPv4.

Cuando el servidor se conecta por sí mismo (reenvíos, proxy, webhooks, proxy binario y de WebSocket, CONNECT-UDP), se
conecta a la dirección que comprobó, lo que frustra el DNS rebinding. Esa protección no se mantiene a través de un proxy
ascendente, que resuelve el nombre por su cuenta; para las herramientas MCP y las descargas de OpenAPI, que vuelven a
buscar el nombre para conectar; y cuando las listas contienen solo nombres, ya que entonces los nombres no se resuelven
para comprobarlos.

Un host que está en esta lista y en [`forwardProxyDeniedHosts`](#hosts-a-los-que-se-deniega-el-reenvío) se rechaza. Un host debe
pasar ambas listas y `forwardProxyBlockPrivateNetworks`. La lista se fija al arrancar (un `PUT` no puede ampliarla), y
una entrada que no tenga ninguna de las formas anteriores se rechaza al fijarla; si llega por otra vía, se rechaza todo
destino hasta que se corrija. Ejemplo: `api.example.com,*.partner.example,203.0.113.0/24`.

### Hosts a los que se deniega el reenvío

Hosts a los que el servidor no debe enviar peticiones, en las mismas formas que
[`forwardProxyAllowedHosts`](#hosts-a-los-que-se-permite-el-reenvío); un host listado se rechaza aunque la lista de permitidos
lo tenga. Se fija al arrancar.

- **Tipo** lista, **valor predeterminado** vacío: ningún host
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyDeniedHosts`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS`

Un bloque CIDR rechaza también los nombres que se resuelven dentro de él, lo que deja fuera los nombres que apuntan a
direcciones internas: `10.0.0.0/8,169.254.169.254`. Un nombre listado rechaza solo ese nombre, no su dirección. Una
lista con cualquier dirección de loopback (`127.0.0.0/8`, `::1`) rechaza todas las direcciones de la propia máquina del
servidor: todo `127.0.0.0/8`, `::1`, `0.0.0.0` y `::`. Para rechazar de una vez todas las direcciones privadas y de
metadatos, usa [`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf).

### Tratar el punto y coma como separador de parámetros de consulta

Divide una cadena de consulta en `;` además de en `&`. Con esto desactivado, un `;` forma parte del valor.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.useSemicolonAsQueryParameterSeparator`
- **Variable de entorno:** `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR`

### Calentamiento al arrancar

Justo después de empezar a escuchar, el servidor se envía a sí mismo una petición en segundo plano, de modo que el coste
único de una primera petición recaiga en esa petición y no en tu primera prueba o sondeo de disponibilidad. Nunca
retrasa el arranque. Desactívalo donde el servidor no deba conectarse a sí mismo.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.startupWarmup`
- **Variable de entorno:** `MOCKSERVER_STARTUP_WARMUP`

### Suponer que todas las peticiones son HTTP

El servidor lee los primeros bytes de cada conexión para decidir qué lleva: HTTP, TLS, SOCKS, HTTP/2 o cualquier otra
cosa, que trata como binaria. Con esto activado, cualquier otra cosa se lee como HTTP.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.assumeAllRequestsAreHttp`
- **Variable de entorno:** `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP`

**Decisión.** Los bytes que no pueden iniciar ninguno de esos protocolos se deciden de inmediato, por pocos que sean. Los
bytes que todavía podrían (`GET` y nada más) esperan hasta un segundo el resto. Una vez que una conexión es binaria,
sigue siéndolo, salvo por un handshake TLS.

**Un mensaje binario** que coincide con una expectativa binaria es respondido por ella. Cuando el servidor está haciendo
proxy de la conexión, todos los demás mensajes se reenvían tal cual (con
[`matchBinaryExpectationsWhenProxying`](#comparar-expectativas-binarias-al-hacer-proxy) desactivado, todos los mensajes). En
otro caso, un mensaje sin coincidencia recibe el texto `unknown message format, only HTTP requests are supported for
mocking or HTTP & binary requests for proxying, but request is not being proxied and request is not valid HTTP`, y se
cierra la conexión.

**Qué cuenta como un mensaje.** Salvo que [`binaryMessageFraming`](#delimitación-de-mensajes-binarios) nombre el protocolo, el
servidor no puede ver dónde termina un mensaje, así que toma lo que pueda leer de una vez, hasta 256 KiB, sean cuantas
sean las lecturas de red o los registros TLS. Una sesión de mensajes pequeños seguidos de uno mayor (una consulta o un
resultado de unos pocos kilobytes) se compara mensaje a mensaje, en claro y sobre TLS, y sobre TLS un mensaje de un solo
registro (hasta unos 16 KiB) se compara siempre entero. Pero:

- un mensaje que llega con el tiempo se compara en trozos, ninguno de los cuales tiene una expectativa: cualquier cosa
  de más de 256 KiB; sobre TLS, un mensaje de varios registros que no llegan juntos; en claro, un mensaje escrito en
  varios pasos o entregado en paquetes con un hueco. Con el cliente en el mismo host, los mensajes de hasta 16 000 bytes
  sobre TLS y 40 000 bytes en claro llegaron siempre enteros en las mediciones; a través de una red, un mensaje en claro
  mayor que un paquete (unos 1400 bytes) puede dividirse;
- los mensajes enviados seguidos sin esperar respuestas se comparan como uno cuando llegan juntos, igual que cuando se
  escriben de una vez, registros TLS incluidos: da a una expectativa todos sus bytes y responde con todas las
  respuestas.

**Un mensaje sin respuesta** necesita una expectativa binaria cuya respuesta no tenga datos (`"binaryResponse": {}`, o un
`binaryData` vacío, que se devuelve sin `binaryData`): el servidor no escribe nada y mantiene abierta la conexión. Un
mensaje sin ninguna expectativa recibe el texto «unknown message format» y una conexión cerrada, inocuo para un mensaje
como el `Terminate` de PostgreSQL.

**Retrasos.** Una respuesta binaria puede tener un `delay`. Las respuestas de una conexión conservan el orden de los
mensajes a los que responden, de modo que una respuesta espera a todas las respuestas retrasadas anteriores; un mensaje
sin coincidencia se responde, y su conexión se cierra, solo después de ellas. Un cliente que no lee sus respuestas deja
de ser leído cuando le esperan 32 KiB de respuestas, como al reenviar: no se descarta nada, sus escrituras se detienen.

**TLS a mitad de conexión.** Se puede simular un protocolo que empieza en claro y luego pasa a TLS en la misma conexión.
Para PostgreSQL: responde el `SSLRequest` de 8 bytes (`00 00 00 08 04 d2 16 2f`) con el byte `S`, y cuando el cliente
inicia su handshake el servidor lo responde con su propio certificado, con los mismos ajustes TLS que cualquier
conexión, luego compara los mensajes descifrados con las expectativas binarias y responde por TLS. Responde `N` y la
conexión sigue en claro. El handshake se reconoce por sus seis primeros bytes, así que un mensaje en claro que empieza
como un ClientHello se toma por uno, y un mensaje de uno a cinco bytes que podría empezar uno (lo más probable, un
`0x16` solo) espera hasta un segundo. Al hacer proxy en lugar de simular, el servidor sigue respondiendo él mismo al
handshake y reenvía cada mensaje descifrado por una nueva conexión TLS, lo que un servidor que espera la petición de
actualización en cada conexión no aceptará.

### Delimitación de mensajes binarios

Cómo corta el servidor una conexión binaria en mensajes antes de comparar, reenviar o registrar cada uno. `RAW` lee lo
que llega de una vez como un mensaje ([arriba](#suponer-que-todas-las-peticiones-son-http)). Nombrar el protocolo permite al
servidor leer el final de cada mensaje a partir del propio mensaje.

-  **Tipo** `RAW`, `POSTGRESQL`, `MYSQL`, `REDIS` o `LENGTH_PREFIX`, en cualquier capitalización; otro valor se registra una vez y se lee
  como `RAW`, **valor predeterminado** `RAW`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.binaryMessageFraming`
- **Variable de entorno:** `MOCKSERVER_BINARY_MESSAGE_FRAMING`

- `POSTGRESQL`: la longitud que lleva cada mensaje (el mensaje de arranque, `SSLRequest`, `GSSENCRequest` y
  `CancelRequest` no tienen byte de tipo; todos los mensajes posteriores sí).
- `MYSQL`: la longitud de 3 bytes con que empieza cada paquete. Una carga de 16 MiB o más, enviada como varios paquetes
  completos y uno final más corto, es un solo mensaje con todas sus cabeceras. Un servidor MySQL habla primero, así que
  el servidor solo puede hacer proxy de MySQL, no simularlo por sí solo: fija
  [`forwardBinaryServerFirstWaitMillis`](#espera-del-primer-mensaje-del-servidor-en-reenvío-binario) (`250`, por ejemplo) en una conexión con un
  destino de reenvío (reenvío de puertos, proxy transparente, protocolo PROXY), y el servidor abre la conexión
  ascendente, retransmite su saludo y delimita los paquetes del cliente de modo que cada uno pueda ser respondido por
  una expectativa o reenviado.
- `REDIS`: un valor RESP2 o RESP3 completo con todo lo que contiene (un comando es un arreglo de cadenas bulk), o una
  línea de comando en línea como `PING`; con una profundidad máxima de 64 niveles.
- `LENGTH_PREFIX`: un campo de longitud que describes con los cuatro ajustes de abajo, para protocolos que empiezan cada
  mensaje con su longitud: el transporte con tramas de Thrift, el protocolo de red de MongoDB, DNS sobre TCP, muchos
  protocolos propios.

Con cualquiera de ellos:

- un mensaje se compara entero llegue como llegue: por pasos, en paquetes, en varios registros TLS, con más de 256 KiB;
- los mensajes enviados juntos (un lote de consulta extendida de `Parse`, `Bind`, `Execute`, `Sync`; comandos de Redis
  con pipelining) se comparan uno a uno, y cada uno necesita su propia expectativa (una con respuesta vacía para un
  mensaje sin respuesta), y sus respuestas se escriben en orden;
- funciona en claro y sobre TLS desde el primer byte. Un handshake a mitad de conexión se reconoce solo donde podría
  empezar un mensaje: en PostgreSQL tras un `SSLRequest`, en MySQL solo justo tras un paquete `SSLRequest`, en Redis y en
  los prefijos de longitud en cualquier límite de mensaje; los bytes dentro de un mensaje nunca se toman por un
  handshake;
- se aplica a las conexiones con proxy, donde cada mensaje se compara o se reenvía por separado. Las respuestas del
  servicio ascendente se retransmiten según llegan; con `POSTGRESQL` el servidor las sigue solo para saber dónde termina
  cada respuesta, y si el servicio ascendente envía una longitud que PostgreSQL no permite, registra una advertencia y
  retransmite el resto sin cambios.

Un mensaje puede tener como máximo [`maxRequestBodySize`](#tamaño-máximo-del-cuerpo-de-una-petición-entrante) bytes. Una conexión que
declara uno más largo, o rompe el protocolo (una longitud de PostgreSQL por debajo del mínimo, paquetes de continuación
de MySQL fuera de secuencia, un valor de Redis sin su byte de tipo o CRLF o anidado demasiado hondo, un prefijo de
longitud más corto que lo que debe contar), se cierra de inmediato con una advertencia. Un mensaje todavía incompleto
cuando se cierra su conexión se descarta. El ajuste abarca todas las conexiones binarias en todos los puertos, así que
úsalo en un servidor que sirva un solo protocolo; se lee cuando una conexión resulta ser binaria.

### Bytes del prefijo de longitud de mensaje binario

Con la delimitación `LENGTH_PREFIX`, el ancho del campo de longitud: 1, 2, 4 u 8 bytes, leído sin signo. Otro valor se
registra una vez y se lee como `4`.

- **Tipo** entero, **valor predeterminado** `4`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.binaryMessageLengthPrefixBytes`
- **Variable de entorno:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES`

### Orden de bytes del prefijo de longitud de mensaje binario

Con la delimitación `LENGTH_PREFIX`, el orden de bytes del campo de longitud: `BIG_ENDIAN` (orden de red) o
`LITTLE_ENDIAN`, en cualquier capitalización. Otro valor se registra una vez y se lee como `BIG_ENDIAN`.

- **Tipo** cadena, **valor predeterminado** `BIG_ENDIAN`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.binaryMessageLengthPrefixByteOrder`
- **Variable de entorno:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER`

### Desplazamiento del prefijo de longitud de mensaje binario

Con la delimitación `LENGTH_PREFIX`, cuántos bytes preceden al campo de longitud, como un byte de tipo o un número
mágico; forman parte del mensaje que se compara. Un valor negativo o no numérico se registra una vez y se lee como `0`.

- **Tipo** entero (bytes), **valor predeterminado** `0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.binaryMessageLengthPrefixOffset`
- **Variable de entorno:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET`

### La longitud del mensaje binario incluye el prefijo

Con la delimitación `LENGTH_PREFIX`, si la longitud cuenta el mensaje entero, incluidos los bytes anteriores al campo y
el propio campo (`true`, como hace MongoDB), o solo lo que sigue al campo (`false`, como hacen el transporte con tramas
de Thrift y DNS sobre TCP). Una longitud de mensaje completo más corta que los bytes anteriores al cuerpo cierra la
conexión.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.binaryMessageLengthIncludesPrefix`
- **Variable de entorno:** `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX`

### HTTP/2 activado

Con esto desactivado, el servidor no ofrece `h2` en ALPN de TLS y no acepta una actualización `h2c`, de modo que los
clientes HTTP/2 vuelven a HTTP/1.1: una forma de probar un cliente sobre HTTP/1.1 sin cambiarlo.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.http2Enabled`
- **Variable de entorno:** `MOCKSERVER_HTTP2_ENABLED`

### Streaming bidireccional de gRPC activado

Responde los métodos gRPC de streaming bidireccional de los descriptores cargados a partir de sus expectativas, sobre
HTTP/2 y HTTP/3. Con esto desactivado, una expectativa para un método así responde `501` con
`gRPC bidi streaming requires the multiplex pipeline (grpcBidiStreamingEnabled=true)`. Los métodos unarios y de
streaming del servidor funcionan en ambos casos. Necesita [gRPC](#configuración-de-grpc) con descriptores cargados.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.grpcBidiStreamingEnabled`
- **Variable de entorno:** `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED`

## Configuración de CORS

Dos reglas distintas deciden lo que un navegador puede hacer con el servidor:

- **El plano de control** (cada ruta `/mockserver/...`, MCP y métricas incluidos), el registro en vivo del panel y el
  WebSocket de callbacks responden solo a las páginas en las que confían, fijadas por
  [`controlPlaneCorsAllowOrigin`](#cors-allow-origin-del-plano-de-control).
- **Las respuestas simuladas y con proxy** llevan cabeceras CORS solo con
  [`enableCORSForAllResponses`](#activar-cors-para-todas-las-respuestas) activado, y entonces siguen
  [`corsAllowOrigin`](#valor-de-cors-allow-origin) y los demás ajustes `cors*`.

```mermaid
flowchart TD
    accTitle: Cómo decide el servidor si una página de navegador puede llamar a su plano de control
    A["Petición a /mockserver/... con una cabecera Origin"] --> B{"¿Origin listado en controlPlaneCorsAllowOrigin?"}
    B -- sí --> OK["Respondida, origen devuelto"]
    B -- "no, o lista vacía" --> C{"¿Página en localhost, 127.0.0.1 o [::1]?"}
    C -- sí --> OK
    C -- no --> D{"¿Página servida por este servidor en un nombre de host de confianza?"}
    D -- sí --> OK
    D -- no --> R["403, el preflight no recibe cabeceras CORS"]
```

### En qué páginas confía el plano de control

Con `controlPlaneCorsAllowOrigin` vacío, una página es de confianza cuando está:

-  en `localhost`, `127.0.0.1` o `[::1]`, en cualquier puerto, con `http` o `https`: un servidor de desarrollo de
  front-end en `http://localhost:3000`, una prueba de navegador; o
- servida por el mismo servidor en el mismo host y puerto, como el panel, cuando se llega al servidor por `localhost`,
  una dirección IP, un nombre de una sola palabra (un nombre corto de servicio de Docker, Compose o Kubernetes como
  `http://mockserver:1080`), un nombre que termina en `.svc` o en `.svc.cluster.` y el dominio del clúster, un nombre
  que termina en `.internal` (el nombre de Docker para el host, un nombre interno de EC2) o un sufijo de
  [`controlPlaneTrustedHostSuffixes`](#sufijos-de-host-de-confianza-del-plano-de-control).

Una página que el servidor sirve con cualquier otro nombre, `https://mockserver.example.com` por ejemplo, es de
confianza solo si está listada, incluso cuando la lista nombra otros orígenes: esto impide que un sitio web apunte su
propio nombre al servidor (DNS rebinding) para que su página parezca una servida por el servidor.

Las peticiones y conexiones WebSocket de cualquier otra página se rechazan con `403` antes de que nada las trate, sea
cual sea su método, y ninguna expectativa puede responderlas; sus preflights no reciben cabeceras
`Access-Control-Allow-*`. Eso incluye `Origin: null`, enviado por iframes en sandbox y páginas abiertas desde un archivo.
curl, las bibliotecas cliente y los clientes HTTP de pruebas no envían `Origin` y no se ven afectados.

Para dejar que una página en otro host use el plano de control (un front-end en `https://app.example.com`, el panel
apuntado a un servidor en otro lugar), lista su origen en `controlPlaneCorsAllowOrigin`. Detrás de un proxy inverso o
ingress que reescribe `Host`, el panel parece una página de otro host: lista la dirección con la que lo abres.

Un preflight para una petición que sirve el plano de control (cualquier ruta `/mockserver/...`, o una ruta heredada como
`/reset` o `/graphql` con un método que se sirve allí) lo responde el servidor con esta regla, no una expectativa. Un
preflight sin coincidencia para otro método en una ruta heredada así, `POST /graphql` para una API GraphQL simulada por
ejemplo, permite solo el método pedido.

Esto impide que otros sitios web usen el plano de control a través del navegador de un visitante, DNS rebinding
incluido. No impide:

- a quien controle tus resoluciones de nombres (una red Wi-Fi hostil, una máquina que suplanta en la red local, acceso
  de escritura al DNS de tu clúster), que puede redirigir cualquier nombre de confianza salvo una dirección IP o
  `localhost`;
- el rebinding de un nombre público en el que decidiste confiar;
- un sitio visitado en un navegador que usa el servidor como su proxy, ya que entonces sus páginas son del mismo origen
  que el servidor.

Donde se dé cualquiera de estos casos (un portátil en un Wi-Fi público, páginas no confiables en un navegador que puede
alcanzar el servidor), activa también la [autenticación del plano de control](control-plane-auth.md).

### Activar CORS para la API REST de mock-server

Responde los preflights CORS (`OPTIONS`) con los que no coincide ninguna expectativa, en cualquier ruta, según la regla
de [`corsAllowOrigin`](#valor-de-cors-allow-origin). El primer preflight que el servidor responde por sí mismo lo activa
para siempre. El plano de control responde sus propios preflights con [su propia
regla](#en-qué-páginas-confía-el-plano-de-control) en ambos casos.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.enableCORSForAPI`
- **Variable de entorno:** `MOCKSERVER_ENABLE_CORS_FOR_API`

### Activar CORS para todas las respuestas

Añade cabeceras CORS a las respuestas simuladas y con proxy, según la regla de
[`corsAllowOrigin`](#valor-de-cors-allow-origin).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.enableCORSForAllResponses`
- **Variable de entorno:** `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES`

### Valor de CORS allow origin

El `access-control-allow-origin` de las respuestas simuladas y con proxy, con
[`enableCORSForAllResponses`](#activar-cors-para-todas-las-respuestas) activado. Vacío devuelve el `Origin` de la petición, y
también lo hace [`corsAllowCredentials`](#valor-de-cors-allow-credentials) en `true`, diga lo que diga este. No toca el
plano de control, el panel ni el WebSocket de callbacks.

- **Tipo** cadena, **valor predeterminado** vacío: el `Origin` de la petición
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.corsAllowOrigin`
- **Variable de entorno:** `MOCKSERVER_CORS_ALLOW_ORIGIN`

### CORS allow origin del plano de control

Los orígenes de navegador autorizados a usar el plano de control, el registro en vivo del panel y el WebSocket de
callbacks, separados por comas: `https://app.example.com, http://ci-browser:8080`. Una página autorizada recibe su
origen de vuelta en `access-control-allow-origin`; [En qué páginas confía el plano de
control](#en-qué-páginas-confía-el-plano-de-control) dice qué permite vacío. `*` deja que todos los sitios web lean y
cambien el servidor a través de los navegadores de sus visitantes: úsalo solo donde no se pueda alcanzar nada sensible.

- **Tipo** lista de orígenes, **valor predeterminado** vacío: las páginas locales y las del propio servidor
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneCorsAllowOrigin`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN`

Se fija al arrancar: `PUT /mockserver/configuration` lo ignora con una advertencia, de modo que el plano de control no
puede ampliarlo.

### Sufijos de host de confianza del plano de control

Más terminaciones de nombre de host en las que una página que sirve el propio servidor, como el panel, puede usar el
plano de control: `corp.example, k8s.example`. Úsalo para un dominio de clúster distinto de `cluster.local`, o para un
nombre privado como `mockserver.corp.example`.

- **Tipo** lista, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneTrustedHostSuffixes`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES`

- Un sufijo cubre los nombres que hay debajo de él, no a sí mismo; `corp.example`, `.corp.example` y `*.corp.example` son
  lo mismo.
- Un sufijo público bajo el que cualquiera puede registrar un nombre (`com`, `co.uk`, `github.io`) no da confianza a
  nada y registra un error al arrancar; cualquier otra entrada inutilizable registra una advertencia.
- Lista solo nombres que el DNS público no pueda resolver: un sitio que pueda apuntar un nombre listado al servidor
  puede usar el plano de control a través de sus visitantes. Quien controle las resoluciones de tu red aún puede
  redirigir un nombre privado, así que usa autenticación donde importe.
- Se fija al arrancar; `PUT /mockserver/configuration` lo ignora con una advertencia.

### Valor de CORS allow methods

El `access-control-allow-methods` de una respuesta CORS. Vacío envía `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT,
PATCH, TRACE`; fíjalo solo para acortar la lista.

- **Tipo** cadena, **valor predeterminado** vacío: `CONNECT, DELETE, GET, HEAD, OPTIONS, POST, PUT, PATCH, TRACE`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.corsAllowMethods`
- **Variable de entorno:** `MOCKSERVER_CORS_ALLOW_METHODS`

### Valor de CORS allow headers

Las cabeceras que una respuesta CORS siempre permite y expone, en `access-control-allow-headers` y
`access-control-expose-headers`; las cabeceras que pide un preflight (`access-control-request-headers`) se añaden a
ellas. Vacío, devuelve lo que pidió el preflight o, cuando no pidió nada, `Allow, Content-Encoding, Content-Length,
Content-Type, ETag, Expires, Last-Modified, Location, Server, Vary, Authorization`.

- **Tipo** cadena, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.corsAllowHeaders`
- **Variable de entorno:** `MOCKSERVER_CORS_ALLOW_HEADERS`

### Valor de CORS allow credentials

El `access-control-allow-credentials` de una respuesta CORS. Cuando es `true`, `access-control-allow-origin` devuelve el
`Origin` de la petición en lugar de [`corsAllowOrigin`](#valor-de-cors-allow-origin), como exigen las credenciales.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.corsAllowCredentials`
- **Variable de entorno:** `MOCKSERVER_CORS_ALLOW_CREDENTIALS`

### Valor de CORS max age

El `access-control-max-age`, en segundos: cuánto tiempo puede un navegador guardar en caché la respuesta a un preflight.
`0` le pide que no lo haga; súbelo para reducir los preflights que un cliente de navegador envía a un servidor de larga
ejecución.

- **Tipo** entero (segundos), **valor predeterminado** `0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.corsMaxAgeInSeconds`
- **Variable de entorno:** `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS`

## Configuración de cabeceras de respuesta predeterminadas

### Cabeceras de respuesta predeterminadas

Cabeceras que se añaden a cada respuesta que envía el servidor (respuestas simuladas, reenviadas y con proxy, el plano
de control y el panel) cuando la respuesta no tiene ya una cabecera con ese nombre, sin distinguir mayúsculas; una
cabecera que fija la expectativa siempre prevalece. Úsalo para cabeceras de toda la organización, como un id de
compilación o de traza.

- **Tipo** cadena, **valor predeterminado** vacío: no se añade ninguna
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.defaultResponseHeaders`
- **Variable de entorno:** `MOCKSERVER_DEFAULT_RESPONSE_HEADERS`

El valor son pares `name=value` separados por `|`: solo `|` separa cabeceras, así que un valor puede contener comas
(`Cache-Control=no-cache, no-store`), y solo el primer `=` de un par separa el nombre del valor. Se recortan los
espacios alrededor de nombres y valores. Por ejemplo `X-Served-By=inventory-mock|X-Build=2026.12`.

## Configuración de restricciones de plantillas

Qué pueden hacer las plantillas de respuesta y de reenvío, y qué pasa cuando una falla. [Plantillas de
respuesta](response-templates.md) describe las plantillas.

### Permitir solo clases concretas en plantillas javascript

Las plantillas JavaScript necesitan un motor JavaScript, que el servidor no incluye: una plantilla JavaScript falla, y
este ajuste y los demás ajustes `javascript*` se aceptan, se nombran en la advertencia de arranque
`JVM-only settings have no effect in mock-server: [...]` y no hacen nada.

Se fija solo al arrancar: `PUT /mockserver/configuration` y el `updateConfiguration` de un cliente lo dejan como está y registran una advertencia; el valor sigue siendo legible en `GET /mockserver/configuration`.

- **Tipo** lista de nombres de clase, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.javascriptAllowedClasses`
- **Variable de entorno:** `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES`

### Desactivar clases en plantillas javascript

Se acepta y no hace nada (véase [arriba](#permitir-solo-clases-concretas-en-plantillas-javascript)).

Se fija solo al arrancar, como arriba.

- **Tipo** lista de nombres de clase, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.javascriptDisallowedClasses`
- **Variable de entorno:** `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES`

### Restringir el contenido permitido en plantillas javascript

Se acepta y no hace nada (véase [arriba](#permitir-solo-clases-concretas-en-plantillas-javascript)).

- **Tipo** lista de cadenas, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.javascriptDisallowedText`
- **Variable de entorno:** `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT`

### Tiempo límite de ejecución de plantillas JavaScript

Se acepta y no hace nada (véase [arriba](#permitir-solo-clases-concretas-en-plantillas-javascript)).

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.javascriptTemplateExecutionTimeout`
- **Variable de entorno:** `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT`

### Tiempo límite de ejecución de plantillas Velocity

El mayor tiempo que puede ejecutarse una plantilla Velocity, en milisegundos. Cuando se acaba el tiempo, la plantilla se
detiene con un error de tiempo límite en su siguiente iteración de `#foreach`, llamada a macro, `#parse`, `#evaluate` o
uso de un bloque `#define`, de modo que un bucle infinito (sobre `[1..2147483647]`, o bucles anidados), una macro
recursiva o una cadena de bloques no pueden retener un hilo de plantillas. Una sola llamada lenta dentro de la plantilla
(una regex con backtracking, un recorrido de un rango enorme) no se puede detener a medias, y el límite es de tiempo, no
de memoria. `0` o menos quita el límite.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.velocityTemplateExecutionTimeout`
- **Variable de entorno:** `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT`

### Responder con un 500 a una plantilla fallida

Una plantilla de respuesta o de reenvío que falla (lanza una excepción, no se analiza, agota el tiempo o produce algo
que no es una respuesta o petición válida) responde `500 Internal Server Error` con `x-mockserver-template-error: true`
y el error como cuerpo de texto plano: la línea y la columna de la plantilla y una pista cuando el motor las da, o la
lista de lo que está mal en la salida. Lo mismo vale para la plantilla de respuesta de un reenvío con sobrescrituras.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.templateFailureAsServerError`
- **Variable de entorno:** `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR`

Con esto desactivado, el error va solo al registro, y la petición recibe:

| Qué falló | Respuesta |
| --- | --- |
| una plantilla de respuesta o de reenvío que lanza una excepción | `404 Not Found`, como una petición con la que nada coincidió |
| una plantilla de respuesta cuya salida no es una respuesta válida | `404 Not Found` |
| una plantilla de reenvío cuya salida no es una petición válida | `502 Bad Gateway` |
| la plantilla de respuesta de un reenvío que lanza una excepción | `502 Bad Gateway` |
| la plantilla de respuesta de un reenvío cuya salida no es válida | la respuesta del servicio ascendente, sin cambios |

El cuerpo del `500` puede citar la plantilla o su salida: desactívalo cuando quienes llaman al mock no deban ver detalles
de las plantillas, o cuando las pruebas esperen el `404`.

### Desactivar la carga de clases en plantillas velocity

Las plantillas Velocity no pueden cargar clases Java (mediante `$request.class.classLoader.loadClass(...)` y similares),
lo que permitiría a cualquiera que pueda crear una expectativa ejecutar comandos en el host. Los valores de la petición,
`$uuid`, `$now`, `$faker` y las herramientas `$json`, `$xml` y `$math` funcionan todos. Las plantillas siguen en
sandbox sea cual sea el valor: `false` registra una advertencia que dice que necesitaría una JVM, y se nombra en la
advertencia de arranque.

Se fija solo al arrancar: `PUT /mockserver/configuration` y el `updateConfiguration` de un cliente lo dejan como está y registran una advertencia; el valor sigue siendo legible en `GET /mockserver/configuration`.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.velocityDisallowClassLoading`
- **Variable de entorno:** `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING`

### Restringir el contenido permitido en plantillas velocity

Texto separado por comas que una plantilla Velocity no debe contener. Cada entrada es una subcadena simple, que
distingue mayúsculas (no una regex); una plantilla que contiene una se rechaza antes de ejecutarse. Una segunda línea de
defensa junto al sandbox, por ejemplo contra `request.class`.

- **Tipo** lista de cadenas, **valor predeterminado** vacío: sin restricción
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.velocityDisallowedText`
- **Variable de entorno:** `MOCKSERVER_VELOCITY_DISALLOWED_TEXT`

### Restringir el contenido permitido en plantillas mustache

Lo mismo para las plantillas Mustache. `{{{,{{&` rechaza las dos formas que renderizan un valor sin escapar, para
plantillas que nunca deben emitir salida en bruto.

- **Tipo** lista de cadenas, **valor predeterminado** vacío: sin restricción
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.mustacheDisallowedText`
- **Variable de entorno:** `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT`

### Semilla de faker de plantillas

Siembra el ayudante `faker` de las plantillas (Velocity `$faker`, Mustache `{{faker.*}}`) para que los mismos
renderizados, en el mismo orden, den los mismos valores en cada ejecución: datos de prueba generados estables. `0` lo
deja sin semilla, aleatorio en cada renderizado. La secuencia es más reproducible cuando los datos se generan uno tras
otro.

- **Tipo** entero, **valor predeterminado** `0` (aleatorio)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.templateFakerSeed`
- **Variable de entorno:** `MOCKSERVER_TEMPLATE_FAKER_SEED`

### Lista de valores del sistema permitidos en plantillas

Las variables de entorno y propiedades del sistema que una plantilla puede leer con el ayudante `systemValue` (Velocity
`$systemValue.env('APP_REGION')`, Mustache `{{#systemValue.env}}APP_REGION{{/systemValue.env}}`, y `property` en lugar
de `env` para una propiedad del sistema).

- **Tipo** lista de nombres, **valor predeterminado** vacío: las plantillas no leen nada
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.templateSystemValueAllowList`
- **Variable de entorno:** `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST`

- Las entradas son nombres exactos (`APP_REGION`) o prefijos que terminan en `*` (`APP_*`), con distinción de
  mayúsculas. Un `*` en otro lugar, o solo, se ignora con una advertencia, de modo que no existe un «permitir todo».
- Una lista cubre ambos tipos, así que `app.*` también permite una variable de entorno con ese nombre (en Windows, con
  cualquier capitalización).
- Un nombre que no está en la lista se lee como vacío, exactamente igual que uno sin fijar, y registra una advertencia
  que lo nombra; una plantilla no puede listar nombres ni valores.
- Diga lo que diga la lista, las plantillas nunca leen los ajustes propios del servidor: los nombres que empiezan por
  `mockserver.` o `MOCKSERVER_` con cualquier capitalización, y `javax.net.ssl.keyStorePassword` y
  `javax.net.ssl.trustStorePassword`. Una entrada que los cubra se informa al arrancar.
- Quien pueda crear expectativas puede devolver estos valores, y quien pueda llamar al mock o leer su registro o su
  panel puede entonces leerlos: nunca listes secretos, evita prefijos amplios como `java.*`, prefiere nombres exactos.
  Una lista no vacía registra una advertencia en cada arranque que nombra lo que pueden leer las plantillas.
- Se fija al arrancar; `PUT /mockserver/configuration` lo ignora con una advertencia.

De las propiedades del sistema que aporta una JVM, `user.home`, `user.dir` y `user.name` se calculan como lo haría una
JVM; en la imagen, que no tiene entrada de usuario ni directorio de trabajo, se leen `?` (o `HOME` cuando está fijada),
`/` y `?`.

## Configuración de inicialización y persistencia

Expectativas cargadas al arrancar y lo que el servidor escribe en disco. [Inicializar
expectativas](initializing-expectations.md) y [Persistir expectativas](persisting-expectations.md) las muestran en uso.

### Clase de inicialización de expectativas

El nombre de una clase que crea expectativas al arrancar. El servidor no carga clases Java: el nombre se busca entre los
[plugins de callback](../../../callback-plugins.md), y uno que ningún plugin aporta se nombra en la advertencia de arranque
`JVM-only settings have no effect in mock-server: [...]`. Para expectativas en un archivo, usa
[`initializationJsonPath`](#ruta-del-archivo-json-de-inicialización-de-expectativas).

- **Tipo** cadena (nombre de clase), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.initializationClass`
- **Variable de entorno:** `MOCKSERVER_INITIALIZATION_CLASS`

### Ruta del archivo JSON de inicialización de expectativas

Un archivo JSON de expectativas que se crean al arrancar: un arreglo de expectativas en la [forma de la API
REST](api.md), tal como las recibe `PUT /mockserver/expectation`. Un patrón glob carga varios archivos.
`mock-server run --init <path>` lo fija.
Se define antes de que arranque el servidor (solo al arrancar): `PUT /mockserver/configuration` y el
`updateConfiguration` de un cliente lo dejan sin cambios y registran un aviso, y `GET /mockserver/configuration` sigue
mostrando el valor con el que arrancó el servidor. Para cargar más expectativas con el servidor en marcha, envíelas a
`PUT /mockserver/expectation`.

- **Tipo** cadena (ruta o glob), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.initializationJsonPath`
- **Variable de entorno:** `MOCKSERVER_INITIALIZATION_JSON_PATH`

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json mock-server run -p 1080
```

### Ruta del archivo OpenAPI de inicialización de expectativas

Una especificación OpenAPI v3, en YAML o JSON, que se convierte en expectativas al arrancar: una por operación, que
responde con ejemplos extraídos de sus esquemas. Un patrón glob carga varias ([Inicializar
expectativas](initializing-expectations.md)). `mock-server run --openapi <spec>` y `mock-server openapi <spec>` lo
fijan.
Se define antes de que arranque el servidor (solo al arrancar): `PUT /mockserver/configuration` y el
`updateConfiguration` de un cliente lo dejan sin cambios y registran un aviso, y `GET /mockserver/configuration` sigue
mostrando el valor con el que arrancó el servidor. Para añadir las operaciones de una especificación con el servidor en
marcha, envíela a `PUT /mockserver/openapi`.

- **Tipo** cadena (ruta, URL o glob), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.initializationOpenAPIPath`
- **Variable de entorno:** `MOCKSERVER_INITIALIZATION_OPENAPI_PATH`

### Vigilar los archivos de inicialización de expectativas

Sondea los archivos JSON y OpenAPI de inicialización y aplica los cambios: las expectativas se crean, actualizan o
eliminan según su clave. `--watch` en la línea de comandos lo fija.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.watchInitializationJson`
- **Variable de entorno:** `MOCKSERVER_WATCH_INITIALIZATION_JSON`

Las expectativas nuevas se crean en el orden del archivo, pero reordenar las existentes no cambia el orden en que se
comparan. Cuando dos expectativas comparten un `id`, en un archivo o entre archivos, se conserva la última, en el lugar
de la primera; `mock-server lint` informa cada sustitución así como `DUPLICATE_ID`.

### Periodo de sondeo de los archivos de inicialización de expectativas

Cada cuánto tiempo, en milisegundos, se leen los archivos vigilados en busca de cambios. Menos recarga antes, más lee
menos. `0` o menos cuenta como `1`.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000` (5 segundos)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.watchInitializationJsonPollPeriodMillis`
- **Variable de entorno:** `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS`

### Fallar ante un error de inicialización

Impide que el servidor arranque cuando falla un inicializador (un archivo JSON u OpenAPI mal formado, una clase de
inicialización que no se encuentra), en lugar de registrar un `WARN` y arrancar sin esas expectativas, algo que en CI o
en Kubernetes puede pasar inadvertido.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.failOnInitializationError`
- **Variable de entorno:** `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR`

Una expectativa no válida en un archivo JSON por lo demás válido (un `statusCode` fuera del rango de 100 a 999, por
ejemplo) se omite con un `WARN` que nombra su posición, id y ruta, y el resto se carga; con esto activado, también
detiene el arranque. Para inicializadores lentos pero válidos, espera en la sonda de disponibilidad
`GET /mockserver/ready`, que responde `503` hasta que terminan y `200` después.

### Persistir las expectativas como JSON

Escribe las expectativas activas en un archivo JSON cada vez que cambian (añadidas, borradas, caducadas), de modo que un
reinicio pueda cargarlas de nuevo. `mock-server run --persist <path>` lo activa y fija la ruta.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistExpectations`
- **Variable de entorno:** `MOCKSERVER_PERSIST_EXPECTATIONS`

Cuando el archivo escrito es también el que se carga al arrancar (la misma ruta que `initializationJsonPath`, o un
archivo que restaura un almacén de blobs en la nube), una expectativa suya que no se pudo cargar desaparecería en el
primer guardado. Por eso, antes de ese guardado el servidor copia el archivo una vez a
`<file>.invalid-entries-<timestamp>.bak` a su lado y registra un `WARN` que nombra la copia: corrige allí las
expectativas y cópialas de vuelta. Si la copia no se puede escribir, el servidor registra un error, no guarda sobre el
archivo y vuelve a intentarlo en el siguiente guardado.

### Ruta del archivo de expectativas persistidas

Dónde escribe [`persistExpectations`](#persistir-las-expectativas-como-json). Fíjalo antes del arranque: un
`PUT /mockserver/configuration` con otro valor se ignora con una advertencia, de modo que quien llama a la API no puede
elegir dónde escribe el servidor.

- **Tipo** cadena (ruta), **valor predeterminado** `persistedExpectations.json`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistedExpectationsPath`
- **Variable de entorno:** `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH`

### Persistir las expectativas grabadas como JSON

Escribe las expectativas grabadas del tráfico con proxy en un archivo JSON, actualizado con cada petición reenviada.
Cargado al arrancar con [`initializationJsonPath`](#ruta-del-archivo-json-de-inicialización-de-expectativas), reproduce el tráfico
grabado como mocks ([Grabar y reproducir](record-and-replay.md)).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistRecordedExpectations`
- **Variable de entorno:** `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS`

### Ruta del archivo de expectativas grabadas persistidas

Dónde escribe [`persistRecordedExpectations`](#persistir-las-expectativas-grabadas-como-json). Se fija antes del arranque; un
`PUT` no puede cambiarlo.

- **Tipo** cadena (ruta), **valor predeterminado** `persistedRecordedExpectations.json`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistedRecordedExpectationsPath`
- **Variable de entorno:** `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH`

### Persistir las peticiones grabadas en disco (NDJSON)

Añade cada intercambio, con proxy (`FORWARDED_REQUEST`) y simulado (`EXPECTATION_RESPONSE`), a un archivo NDJSON al
completarse: un objeto JSON compacto, petición y respuesta, por línea. Las líneas se escriben en lotes pequeños: cuando
el servidor se ha puesto al día con la grabación, antes de que una importación desde disco lea el archivo y al apagar,
de modo que una terminación brusca pierde como máximo los últimos KB. El archivo se abre para añadir y sobrevive a los
reinicios, así que conserva todo el historial mientras el registro de eventos en memoria descarta las entradas antiguas.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistRecordedRequestsToDisk`
- **Variable de entorno:** `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK`

Los cuerpos se escriben enteros, antes de que [`maxLoggedBodyBytes`](#máximo-de-bytes-de-cuerpo-registrados-por-entrada) recorte la
copia en memoria. [Proxy de tráfico de LLM y de cuerpos grandes](#proxy-de-tráfico-de-llm-y-de-cuerpos-grandes-sin-oom) lo
combina con [`maxEventLogSizeInBytes`](#tamaño-máximo-del-registro-de-eventos-en-bytes).

### Ruta del archivo de peticiones grabadas persistidas

Dónde añade [`persistRecordedRequestsToDisk`](#persistir-las-peticiones-grabadas-en-disco-ndjson). Una sesión nueva amplía el
mismo archivo: trunca el archivo tú mismo entre sesiones para empezar de cero. Se fija antes del arranque; un `PUT` no
puede cambiarlo.

- **Tipo** cadena (ruta), **valor predeterminado** `recordedRequests.ndjson`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.persistedRecordedRequestsPath`
- **Variable de entorno:** `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH`

## Configuración de la verificación

### Número máximo de peticiones que se devuelven en un fallo de verificación

El mayor número de peticiones registradas que una verificación fallida lista una por una; superado, el mensaje no las
lista.

- **Tipo** entero, **valor predeterminado** `10`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maximumNumberOfRequestToReturnInVerificationFailure`
- **Variable de entorno:** `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE`

El nombre de la variable de entorno dice `REQUESTS`, a diferencia del de la propiedad.

## Configuración del proxy

Cómo reenvía el servidor las peticiones y hace de proxy del tráfico: qué pasa por el proxy, cómo se conecta al servicio
ascendente y qué hace cuando este falla. [Proxy](proxy.md) trata las tareas.

```mermaid
flowchart TD
    accTitle: Qué hace el servidor con una petición con la que no coincide ninguna expectativa
    A["La petición no coincide con ninguna expectativa"] --> B{"¿Coincide un prefijo de proxyPass?"}
    B -- sí --> F["Reenviar al destino de la asignación"]
    B -- no --> C{"Reenvío de puertos: ¿proxyRemotePort fijado?"}
    C -- sí --> G["Reenviar a proxyRemoteHost:proxyRemotePort"]
    C -- no --> D{"¿attemptToProxyIfNoMatchingExpectation y Host nombra a otro servidor?"}
    D -- sí --> H["Proxy al Host que nombra"]
    D -- no --> N["404"]
```

### Configuración del proxy: generar una CA segura única

Genera la propia autoridad certificadora del servidor, un par de claves único para él, en el primer arranque y la guarda
en
[`directoryToSaveDynamicSSLCertificate`](#directorio-donde-guardar-la-autoridad-certificadora-x509-y-la-clave-privada-dinámicas-de-entrada),
en lugar de la CA integrada, cuya clave privada es pública. Es lo mismo que
[`dynamicallyCreateCertificateAuthorityCertificate`](#crear-dinámicamente-la-autoridad-certificadora-x509-de-entrada), con el
nombre propio de las configuraciones de proxy. Úsalo para todo lo que sea compartido, de larga vida o usado por un
equipo. `mock-server run --proxy-setup` lo fija e imprime el bloque de configuración de abajo.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxySetup`
- **Variable de entorno:** `MOCKSERVER_PROXY_SETUP`

`GET /mockserver/proxyConfiguration` devuelve el certificado de la CA y los ajustes del proxy cuando se pide, sea cual
sea la forma en que se arrancó el servidor.

### Registro de la configuración del proxy: imprimir un bloque para copiar y pegar al arrancar

Imprime un bloque «Proxy Setup» al arrancar: la ruta absoluta del certificado de la CA y las variables que hay que
exportar (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`), como líneas `export` de Unix y
líneas `$env:` de PowerShell, listas para pegar. Con esto activado, el servidor también escribe el certificado de la CA
en `mockserver-ca.pem` en el directorio de certificados al arrancar; con esto desactivado, escribe el archivo en el
primer `GET /mockserver/proxyConfiguration`.

- **Tipo** booleano, **valor predeterminado** `false`; el binario y la imagen lo activan cuando arrancan el servidor
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxySetupLogging`
- **Variable de entorno:** `MOCKSERVER_PROXY_SETUP_LOGGING`

Un servidor que arranca una suite de pruebas mediante `ClientAndServer` permanece en silencio salvo que lo fijes.

### Intentar hacer proxy de la petición si no hay expectativa coincidente

Cuando ninguna expectativa coincide y el `Host` de la petición nombra a otro servidor, no a una de las direcciones
propias del servidor (`localhost`, `127.0.0.1`, el nombre de la máquina), el servidor hace proxy de la petición hacia
allí; un servicio ascendente inalcanzable (rechazo, error de TLS, tiempo agotado) da `502 Bad Gateway`. Una petición que
no es para otro host recibe `404`. Con esto desactivado, una petición sin coincidencia recibe siempre `404` salvo que el
servidor se ejecute como proxy (reenvío de puertos, `proxyPass`).

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.attemptToProxyIfNoMatchingExpectation`
- **Variable de entorno:** `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION`

Está previsto que el valor predeterminado pase a ser `false` en una futura versión mayor; hasta que lo fijes, el
servidor registra al arrancar una advertencia que lo dice. Si usas el servidor como proxy, fíjalo en `true`.

### Proxy binario

No es un ajuste: cómo retransmite el servidor una conexión binaria (no HTTP) cuando su servicio ascendente es fijo
(reenvío de puertos con `proxyRemotePort`, una cabecera del protocolo PROXY o proxy transparente).

- **Una conexión ascendente por conexión de cliente**, abierta mientras lo esté la del cliente, aunque esté inactiva; los
  bytes pasan en ambos sentidos según llegan. Funciona un protocolo de sesión (un inicio de sesión de base de datos
  seguido de consultas), y también un servidor que envía datos sin que se los pidan.
- **Sin plazo de respuesta.** Un cliente cuyo servicio ascendente nunca responde permanece conectado hasta que un lado
  cierra; el keep-alive de TCP ([`forwardSocketKeepAlive`](#keep-alive-tcp-de-las-conexiones-ascendentes)) aún detecta un servicio
  ascendente que ha desaparecido.
- **Cierre.** Cuando cierra el servicio ascendente, el servidor transmite lo que envió y cierra la conexión del cliente.
  Cuando cierra el cliente, el servidor entrega lo que envió el cliente y cierra la conexión ascendente; un servicio
  ascendente que ha dejado de leer se cierra 5 segundos después de todos modos.
- **Contrapresión.** Ninguno de los dos lados se almacena en búfer para el otro: el servidor deja de leer el lado más
  rápido hasta que el más lento se pone al día, así que un cliente que no lee sus respuestas no es leído. También se
  detiene cuando más de 64 mensajes esperan a notificarse a un listener de proxy binario. No se descarta nada. Una
  conexión ascendente que no toma nada durante [`responseWriteStallTimeoutMillis`](#tiempo-límite-de-bloqueo-de-escritura-de-respuesta) hace
  que se cierren ambas conexiones.
- **El registro** recibe una entrada «returning binary response» por cada lectura del servicio ascendente, incluidas las
  lecturas que no responden a ningún mensaje.
- **Un listener de proxy binario** es informado de cada mensaje del cliente en cuanto se lee, en orden, en su propio
  hilo. La respuesta que recibe se completa con los primeros bytes del servicio ascendente tras ese mensaje, o con
  `null` si llega antes el siguiente mensaje del cliente o un cierre; los demás bytes ascendentes van a su
  `onUpstreamMessage`, si lo tiene.
-  **Rechazos.** Una dirección ascendente que
  [`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf) bloquea, o un servicio
  ascendente inalcanzable, cierra la conexión del cliente con una advertencia.
- **TLS a mitad de conexión** (`sslmode=require` de PostgreSQL): el `SSLRequest` va en claro al servicio ascendente y la
  respuesta vuelve; cuando el cliente inicia TLS, el servidor responde con su propio certificado e inicia TLS con el
  servicio ascendente en la misma conexión. Comprueba el certificado del servicio ascendente como en cualquier
  reenvío ([`forwardProxyTLSX509CertificatesTrustManagerType`](#grupo-de-certificados-de-confianza-de-salida), cuyo valor
  predeterminado `ANY` acepta cualquier certificado: usa `JVM` o `CUSTOM` para verificarlo), y presenta
  [`forwardProxyPrivateKey`](#clave-privada-de-cliente-de-salida-fija) y su cadena si el servicio ascendente pide un
  certificado de cliente. Un handshake fallido, o uno más largo que
  [`socketConnectionTimeout`](#tiempo-límite-máximo-de-conexión-de-socket-en-milisegundos), cierra ambas conexiones con una
  advertencia.
- **TLS desde el primer byte** funciona del mismo modo: una conexión ascendente que empieza con TLS, con las mismas
  comprobaciones.
- **A través de un proxy ascendente**, la única conexión ascendente es un túnel: SOCKS5 para `forwardSocksProxy`, HTTP
  `CONNECT` para `forwardHttpsProxy` o `forwardHttpProxy` (`forwardHttpsProxy` cuando están fijados ambos), con
  [`forwardProxyAuthenticationUsername`](#usuario-de-autenticación-de-proxy-para-peticiones-reenviadas) y la contraseña si está
  fijada. A un host de [`noProxyHosts`](#hosts-que-omiten-el-proxy) se llega directamente. Si el proxy rechaza el túnel
  (`407`, por ejemplo) o no se puede alcanzar, se cierra la conexión del cliente y la advertencia nombra el proxy, su
  ajuste y su respuesta.
- **El nombre enviado al servicio ascendente por TLS** (como SNI, y comprobado contra el certificado con la
  verificación de nombre de host activada) es el nombre de host del servicio ascendente; cuando solo se conoce su
  dirección (una cabecera PROXY, proxy transparente, una dirección en `proxyRemoteHost`), es el nombre que envió el
  cliente, si lo hay.

`forwardBinaryRequestsUseSingleConnection` y `forwardBinaryRequestsWithoutWaitingForResponse` ya no existen: fijados como
propiedad del sistema, variable de entorno o clave del archivo de propiedades, cada uno se ignora con una advertencia al
arrancar; en un archivo de configuración JSON, en silencio.

**PostgreSQL a través del servidor** funciona con `sslmode=require`. El cliente ve el certificado del servidor, no el de
la base de datos, así que:

- **El channel binding de SCRAM** (`SCRAM-SHA-256-PLUS`, que los clientes recientes usan cuando se ofrece sobre TLS)
  falla. Desactívalo en el cliente (`channelBinding=disable` para JDBC, `channel_binding=disable` para libpq y `psql`), o
  da al servidor el certificado y la clave de la base de datos: [`privateKeyPath`](#clave-privada-de-entrada-fija),
  [`x509CertificatePath`](#cadena-de-certificados-x509-de-entrada-fija) y
  [`certificateAuthorityCertificate`](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija) fijado a la CA que lo
  firmó.
- **Los certificados de cliente** no pasan: una base de datos que usa autenticación `cert` ve el certificado de cliente
  del servidor.
- El TLS directo de PostgreSQL 17 (`sslnegotiation=direct`) no se admite.

No se admiten: los protocolos en que el servidor habla primero (MySQL, SMTP) salvo que se fije
[`forwardBinaryServerFirstWaitMillis`](#espera-del-primer-mensaje-del-servidor-en-reenvío-binario), ya que una conexión se sabe binaria solo
cuando el cliente envía algo; y las conexiones binarias dentro de un túnel `CONNECT` o SOCKS a través del servidor.

### Comparar expectativas binarias al hacer proxy

En una conexión binaria retransmitida, cada mensaje del cliente se compara con las expectativas binarias: uno cuyos
bytes son iguales a los de una expectativa es respondido con su respuesta binaria y, por defecto, no se envía al
servicio ascendente; todos los demás mensajes se reenvían. Sin expectativas binarias, todo se reenvía. Con esto
desactivado, no se compara nada.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.matchBinaryExpectationsWhenProxying`
- **Variable de entorno:** `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING`

Permite que una prueba use un servidor real durante la mayor parte de una sesión y simule una parte: con un cliente
PostgreSQL en modo de consulta simple y autocommit, un resultado enlatado para un `SELECT`, un error para un `INSERT`
(con `Times.once()`, de modo que el reintento llegue a la base de datos), o ninguna respuesta a una consulta para probar
el tiempo límite del cliente. Abarca toda conexión binaria retransmitida, incluida la de un túnel de proxy ascendente.
Déjalo activado solo si las expectativas binarias que registras están pensadas para responder a mensajes con proxy.

Qué ocurre en el servicio ascendente se elige por expectativa, mediante el `upstream` de la respuesta binaria:

| `upstream` | El servidor |
| --- | --- |
| `ANSWER_ONLY` (predeterminado) | escribe la respuesta binaria; el mensaje no se reenvía |
| `ANSWER_AND_FORWARD` | escribe la respuesta binaria y reenvía el mensaje (un `INSERT` ocurre de verdad); la respuesta del servicio ascendente se descarta |
| `FORWARD_AND_REPLACE` | reenvía el mensaje y, cuando la respuesta del servicio ascendente ha terminado, escribe en su lugar la respuesta binaria; con un `delay`, no antes de ese tiempo tras el mensaje, reteniendo detrás las respuestas ascendentes posteriores |

En JSON el modo es un campo de la respuesta binaria: `"binaryResponse": {"binaryData": "<base64>", "upstream":
"FORWARD_AND_REPLACE"}`; el `binaryResponse(bytes).withUpstream(BinaryResponse.Upstream.FORWARD_AND_REPLACE)` del
cliente Java fija lo mismo.

Los dos últimos necesitan [`binaryMessageFraming`](#delimitación-de-mensajes-binarios) `POSTGRESQL`, para saber dónde termina una
respuesta: en `ReadyForQuery` para un `Query` simple; para un lote de consulta extendida (`Parse`, `Bind`, `Describe`,
`Execute` hasta `Sync`), en el `ReadyForQuery` tras el `Sync`, de modo que una expectativa sobre el `Parse` del lote
descarta o sustituye la respuesta a todo el lote (da a la sustitución todos los mensajes que espera el cliente, de
`ParseComplete` a `ReadyForQuery`; para un cliente que envía `Flush` y espera antes de `Sync`, usa
`ANSWER_AND_FORWARD`). `CopyData`, `Terminate` y otros mensajes sin respuesta no tienen nada que descartar; una
sustitución para uno se escribe cuando terminan las respuestas anteriores. Sin esa delimitación, cualquiera de los dos
modos se responde como `ANSWER_ONLY` con una advertencia por conexión. Sin servicio ascendente, toda coincidencia es
`ANSWER_ONLY`.

Antes de confiar en ello:

- **El servicio ascendente nunca ve un mensaje `ANSWER_ONLY`**, así que la respuesta enlatada debe ajustarse al estado
  real del servicio ascendente. Para PostgreSQL: responde con el estado de transacción real de la sesión
  (`ReadyForQuery` con `I` fuera de una transacción); no respondas sentencias de las que dependen las posteriores
  (`BEGIN`, `SET`, `PREPARE`, un `Parse` con nombre); no respondas el arranque, la autenticación ni `SSLRequest`.
- **Los bytes deben ser exactos.** Sin delimitación, lo que se lee de una vez es un mensaje: dos mensajes enviados juntos
  son uno, un mensaje grande puede llegar en partes. Los bytes que difieren no coinciden y se reenvían sin cambios, así
  que la sesión continúa pero responde el servidor real: comprueba en la prueba que la expectativa coincidió. Para
  obtener los bytes exactos, pasa el cliente una vez por el servidor y copia el mensaje del registro.
- **Orden.** Las respuestas del servicio ascendente llegan al cliente en el orden del servicio ascendente, las del
  servidor en el orden de sus mensajes, pero nada ordena unas respecto a otras; un cliente que espera cada respuesta no
  se ve afectado. Cuando el servidor escribe una respuesta mientras un mensaje reenviado sigue sin respuesta, registra
  una advertencia de que pueden llegar desordenadas. Una respuesta ascendente no se retiene tras una respuesta
  retrasada, salvo tras una sustitución `FORWARD_AND_REPLACE`.
- Una expectativa cuya acción no es una respuesta binaria no responde a un mensaje con proxy: el mensaje se reenvía, con
  una advertencia. Una con una petición binaria vacía, o con `not`, coincide con todos (o casi todos) los mensajes.
- Un mensaje respondido se registra como en una simulación normal y no se notifica a un listener de proxy binario; una
  conexión cuyos mensajes se responden todos no abre ninguna conexión ascendente. Los mensajes reenviados con
  `ANSWER_AND_FORWARD` o `FORWARD_AND_REPLACE` se notifican con lo que envió el servicio ascendente; un mensaje
  ascendente que llega mientras se descarta una respuesta (un aviso, por ejemplo) se descarta con ella.
- **Coste.** Un mensaje retransmitido se compara solo cuando podría coincidir: existe una expectativa binaria con
  exactamente sus bytes, o una expectativa binaria sin bytes, con `not`, o una condicional. Los demás mensajes se
  reenvían sin comparar y no añaden entradas de coincidencia; el registro sigue mostrando cada mensaje recibido y
  reenviado.

### Espera del primer mensaje del servidor en reenvío binario

Cuánto tiempo, en milisegundos, espera el servidor el primer byte de un cliente antes de tomar la conexión como binaria
y conectarse al servicio ascendente, para los protocolos en que el servidor habla primero (MySQL, SMTP, FTP): el cliente
espera un saludo que de otro modo nunca llegaría. Pasada la espera, el servidor abre la conexión ascendente y pasa el
saludo, y todo lo que sigue, al cliente. Unos cientos de milisegundos suelen bastar. `0` espera al cliente.

- **Tipo** entero (milisegundos), **valor predeterminado** `0` (espera al cliente)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardBinaryServerFirstWaitMillis`
- **Variable de entorno:** `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS`

Se aplica solo donde el servicio ascendente es fijo (reenvío de puertos, una cabecera del protocolo PROXY, proxy
transparente), también a través de un proxy ascendente, y no hace nada con
[`assumeAllRequestsAreHttp`](#suponer-que-todas-las-peticiones-son-http) activado. Un cliente que se conecta y envía HTTP solo tras la
espera, como un pool que abre conexiones antes de usarlas, se retransmite como binario y sus peticiones no se comparan:
déjalo en `0` en un puerto que sirva a esos clientes.

### Reutilizar conexiones ascendentes (pool de conexiones)

Mantiene conexiones ascendentes keep-alive inactivas, por host, puerto y esquema, y las reutiliza para la siguiente
petición: sin handshakes TCP y TLS repetidos, más rendimiento al reenviar al mismo servicio ascendente y sin quedarse sin
puertos locales con un reenvío sostenido. Con esto desactivado, cada reenvío abre una conexión y la cierra tras la
respuesta.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardConnectionPoolEnabled`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED`

Se agrupan en el pool las conexiones keep-alive de HTTP/1.1 y las de HTTP/2 (HTTP/2 con un stream nuevo por petición,
de modo que un cliente que habla HTTP/2 a través de un túnel `CONNECT` no abre una conexión ascendente por petición).
HTTP/3, el reenvío binario, las respuestas en streaming y las conexiones por el túnel de un proxy ascendente no. Una
conexión vuelve al pool solo cuando está limpia: nada sin decodificar tras la respuesta. Una que el servicio ascendente
cerró, que respondió `Connection: close` o que devolvió algo que no es HTTP válido (como hace una acción `error`) nunca
se reutiliza.

### Máximo de conexiones inactivas en el pool por servicio ascendente

El mayor número de conexiones inactivas que se conservan por servicio ascendente; las demás se cierran en lugar de
agruparse, de modo que el pool nunca bloquea. Los valores inferiores a `1` cuentan como `1`.

- **Tipo** entero, **valor predeterminado** `8`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardConnectionPoolMaxIdlePerKey`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY`

### Tiempo límite de las conexiones inactivas del pool en milisegundos

Cuánto tiempo se conserva una conexión inactiva del pool antes de cerrarla, en milisegundos. `0` la conserva hasta que
el servicio ascendente la cierra. Mantenlo por debajo de la ventana de inactividad del servicio ascendente o de un NAT,
de modo que las conexiones se cierren antes de que se descarten en silencio.

- **Tipo** entero (milisegundos), **valor predeterminado** `30000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardConnectionPoolIdleTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS`

### Mantener calientes las conexiones del pool bajo carga sostenida

Tras una ráfaga, el pool conserva como máximo
[`forwardConnectionPoolMaxIdlePerKey`](#máximo-de-conexiones-inactivas-en-el-pool-por-servicio-ascendente) conexiones y cierra el resto. A
tasas muy altas contra un servicio ascendente rápido (respuestas muy por debajo de un milisegundo), las peticiones se
envían más deprisa de lo que vuelven las conexiones, así que cada una abre una nueva y el excedente se cierra de nuevo:
el rendimiento queda limitado por el establecimiento de conexiones. Con esto activado, las conexiones liberadas se
conservan, hasta [`forwardConnectionPoolMaxTotalPerKey`](#máximo-de-conexiones-calientes-en-el-pool-por-servicio-ascendente), de modo que el
pool crece hasta la concurrencia y se reutiliza; las inactivas siguen cerrándose tras el tiempo límite de inactividad.
Úsalo para reenvío sostenido o inyección de carga contra un servicio ascendente rápido.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardConnectionPoolKeepAlive`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE`

### Máximo de conexiones calientes en el pool por servicio ascendente

El mayor número de conexiones que se mantienen calientes por servicio ascendente con
[`forwardConnectionPoolKeepAlive`](#mantener-calientes-las-conexiones-del-pool-bajo-carga-sostenida) activado; nunca por debajo de
`forwardConnectionPoolMaxIdlePerKey`.

- **Tipo** entero, **valor predeterminado** `2000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardConnectionPoolMaxTotalPerKey`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY`

### Keep-alive TCP de las conexiones ascendentes

Activa el keep-alive de TCP (`SO_KEEPALIVE`) en las conexiones ascendentes, de modo que el sistema operativo detecte
antes un servicio ascendente muerto o semiabierto (útil en peticiones largas o en streaming) y las asignaciones de NAT y
de cortafuegos se mantengan mientras una conexión del pool espera. En Linux los temporizadores se fijan con los tres
ajustes de abajo, de modo que un par muerto se detecta en unos dos minutos y no en las dos horas habituales del
sistema; en otros sistemas se aplican los temporizadores del sistema. Cuesta una sonda ocasional en una conexión
inactiva.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardSocketKeepAlive`
- **Variable de entorno:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE`

### Segundos de inactividad del keep-alive TCP de las conexiones ascendentes

Cuánto tiempo, en segundos, está inactiva una conexión ascendente antes de la primera sonda. Solo en Linux; los valores
inferiores a `1` cuentan como `1`.

- **Tipo** entero (segundos), **valor predeterminado** `60`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardSocketKeepAliveIdleSeconds`
- **Variable de entorno:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS`

### Intervalo en segundos del keep-alive TCP de las conexiones ascendentes

Segundos entre sondas una vez iniciado el sondeo. Solo en Linux; los valores inferiores a `1` cuentan como `1`.

- **Tipo** entero (segundos), **valor predeterminado** `15`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardSocketKeepAliveIntervalSeconds`
- **Variable de entorno:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS`

### Número de sondas del keep-alive TCP de las conexiones ascendentes

Sondas sin respuesta tras las cuales se cierra la conexión. Solo en Linux; los valores inferiores a `1` cuentan como
`1`. Con los valores predeterminados, un par muerto se detecta unos 60 + 4 × 15 = 120 segundos después de quedarse en
silencio.

- **Tipo** entero, **valor predeterminado** `4`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardSocketKeepAliveCount`
- **Variable de entorno:** `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT`

### Reenviar peticiones ascendentes con HTTP/2

Reenvía por HTTP/2 una petición que llegó por HTTP/2; de lo contrario, todo reenvío es HTTP/1.1. HTTP/2 se negocia con
ALPN solo sobre TLS: una petición HTTP simple se reenvía por HTTP/1.1 en ambos casos. Las conexiones ascendentes HTTP/2
se agrupan en el pool como las de HTTP/1.1.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyHttp2Enabled`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED`

### Actualizar las peticiones reenviadas a HTTP/2

Ofrece HTTP/2 al servicio ascendente en todo reenvío TLS, aunque el cliente hablara HTTP/1.1, y vuelve a HTTP/1.1 si el
servicio ascendente no lo acepta. Algunos servicios ascendentes envían la cabecera de una respuesta en streaming
(server-sent events) de inmediato por HTTP/2 pero la retienen por HTTP/1.1; por HTTP/2 el servidor puede pasar la
cabecera de inmediato. Se aplica a las expectativas `forward` y a la ruta del proxy HTTPS, así que es el ajuste que hay
que usar al grabar una herramienta como la CLI de un asistente de programación cuyo backend retiene la cabecera de su
stream por HTTP/1.1, algo que de otro modo se ve como un tiempo límite de cabecera de streaming. Las peticiones HTTP
simples siguen siendo HTTP/1.1; las conexiones HTTP/2 en streaming no se agrupan en el pool.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyHttp2Upgrade`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE`

### Límite de bucles de reenvío

Cuántas veces reenvía el servidor la misma petición antes de considerarla un bucle. Un reenvío, una asignación
`proxyPass` o una actualización de WebSocket reenviada que vuelve al propio servidor coincidiría de nuevo en cada salto,
abriendo cada uno una conexión, hasta que se agoten los puertos o los archivos.

- **Tipo** entero, **valor predeterminado** `10`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardLoopMaxHops`
- **Variable de entorno:** `MOCKSERVER_FORWARD_LOOP_MAX_HOPS`

Cada reenvío añade una cabecera `x-mockserver-forwarded-by` con un identificador del servidor, aleatorio y nuevo en cada
arranque. Una petición que este servidor ya ha reenviado este número de veces recibe `508 Loop Detected`, con un cuerpo
que dice por qué y qué comprobar. Un servidor cuenta solo sus propias entradas, así que funcionan las cadenas de
servidores, y también un reenvío deliberado de vuelta al servidor (a una ruta que responde otra expectativa), hasta el
límite. El servicio ascendente ve la cabecera; las expectativas grabadas la omiten. `0` no envía cabecera y desactiva la
detección, para servicios ascendentes que rechazan cabeceras desconocidas.

### Reintentar peticiones reenviadas ante un fallo transitorio

Cuántas veces se reintenta una petición reenviada o con proxy tras un fallo transitorio: una conexión rechazada o
reiniciada, un tiempo agotado, o `502`, `503` o `504` del servicio ascendente. Solo se reintentan los métodos
idempotentes (`GET`, `HEAD`, `OPTIONS`, `PUT`, `DELETE`, `TRACE`), nunca `POST` ni `PATCH`. `0` envía cada petición una
sola vez.

- **Tipo** entero, **valor predeterminado** `0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyRetryCount`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT`

No se reintentan, ya que un reintento fallaría igual o repetiría una petición que el servicio ascendente ya tiene: un
reenvío que el servidor no puede preparar con su propia configuración (una clave de salida que no es PEM válido), una
respuesta ascendente que no es HTTP legible (el cliente recibe `502` que dice por qué) y un proxy ascendente al que no se
puede llegar (su nombre no se resuelve, o rechaza o ignora la conexión), que registra una advertencia que nombra el
proxy la primera vez.

### Espera entre reintentos en milisegundos

La espera base entre reintentos, en milisegundos; crece con cada intento (una base, luego dos, y así sucesivamente). `0`
reintenta de inmediato.

- **Tipo** entero (milisegundos), **valor predeterminado** `100`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyRetryBackoffMillis`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS`

### Cortacircuitos del servicio ascendente

Un cortacircuitos por servicio ascendente (host y puerto): tras
[`forwardProxyCircuitBreakerFailureThreshold`](#umbral-de-fallos-del-cortacircuitos) fallos seguidos se abre, y las
peticiones a ese servicio ascendente reciben `503` de inmediato durante
[`forwardProxyCircuitBreakerWindowMillis`](#ventana-de-apertura-del-cortacircuitos-en-milisegundos) en lugar de esperar a un servicio
ascendente muerto. Después pasa una petición de prueba: si tiene éxito, cierra el cortacircuitos; si falla, lo abre otra
ventana. Cada servidor tiene sus propios cortacircuitos, que se borran con su reinicio. Con las
[métricas](#activar-métricas) activadas, `mock_server_upstream_circuit_open` es el número de servicios ascendentes
abiertos.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyCircuitBreakerEnabled`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED`

Un fallo que no dice nada del servicio ascendente no cuenta en ningún sentido: la propia configuración del servidor (una
clave o un certificado de salida no válidos, un destino que `forwardProxyBlockPrivateNetworks` rechaza), cabeceras
ascendentes por encima de [`maxHeaderSize`](#tamaño-máximo-de-las-cabeceras-de-una-petición-http), o un proxy ascendente al que no se puede
llegar, de modo que un solo proxy roto no abre todos los cortacircuitos que hay detrás. Un proxy al que se llega pero
que dice que no pudo llegar al servicio ascendente es un fallo de ese servicio ascendente.

### Umbral de fallos del cortacircuitos

Fallos seguidos hacia un servicio ascendente que abren su cortacircuitos. Los valores inferiores a `1` cuentan como `1`.

- **Tipo** entero, **valor predeterminado** `5`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyCircuitBreakerFailureThreshold`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD`

### Ventana de apertura del cortacircuitos en milisegundos

Cuánto tiempo responde `503` un cortacircuitos abierto antes de dejar pasar una petición de prueba, en milisegundos. Los
valores inferiores a `1` cuentan como `1`.

- **Tipo** entero (milisegundos), **valor predeterminado** `30000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyCircuitBreakerWindowMillis`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS`

### Proxy HTTP para peticiones reenviadas

Un proxy HTTP, `host:port`, por el que pasa todo reenvío, direccionado por la cabecera `Host`. A los hosts de
[`noProxyHosts`](#hosts-que-omiten-el-proxy) se llega directamente.

- **Tipo** cadena (`host:port`), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardHttpProxy`
- **Variable de entorno:** `MOCKSERVER_FORWARD_HTTP_PROXY`

### Proxy HTTPS para peticiones reenviadas

Un proxy HTTPS, `host:port`, por el que pasa todo reenvío con `CONNECT`, que también hace de túnel de TLS. El servidor no
resuelve el destino: envía el nombre en el `CONNECT` y el proxy lo resuelve, lo que funciona donde solo el proxy puede
resolver nombres externos. A los hosts de `noProxyHosts` se llega directamente.

- **Tipo** cadena (`host:port`), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardHttpsProxy`
- **Variable de entorno:** `MOCKSERVER_FORWARD_HTTPS_PROXY`

### Proxy SOCKS para peticiones reenviadas

Un proxy SOCKS, `host:port`, por el que pasa todo reenvío, con TLS en túnel dentro. El nombre del destino va al proxy,
que lo resuelve; una dirección se envía como dirección. A los hosts de `noProxyHosts` se llega directamente.

- **Tipo** cadena (`host:port`), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardSocksProxy`
- **Variable de entorno:** `MOCKSERVER_FORWARD_SOCKS_PROXY`

Por ejemplo `-Dmockserver.forwardSocksProxy=127.0.0.1:1090`.

### Usuario de autenticación de proxy para peticiones reenviadas

El nombre de usuario que el servidor da a un proxy ascendente para `CONNECT` (un proxy HTTPS, o un túnel para tráfico
binario).

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyAuthenticationUsername`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME`

### Contraseña de autenticación de proxy para peticiones reenviadas

La contraseña que lo acompaña. `GET /mockserver/configuration` nunca la devuelve.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyAuthenticationPassword`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD`

### Realm de la autenticación de proxy hacia mock-server

El realm de la cabecera `Proxy-Authenticate` del `407 Proxy Authentication Required` que el servidor envía a un cliente
que lo usa como proxy sin las [credenciales requeridas](#usuario-requerido-para-la-autenticación-de-proxy-hacia-mock-server).
Es solo una etiqueta que muestran los clientes; no cambia nada sobre quién entra.

- **Tipo** cadena, **valor predeterminado** `MockServer HTTP Proxy`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyAuthenticationRealm`
- **Variable de entorno:** `MOCKSERVER_PROXY_SERVER_REALM`

La variable de entorno es `MOCKSERVER_PROXY_SERVER_REALM`, a diferencia del nombre de la propiedad.

### Usuario requerido para la autenticación de proxy hacia mock-server

El nombre de usuario que debe dar un cliente para usar el servidor como proxy. Con él y la contraseña fijados, una
petición de proxy sin ellos recibe `407`.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyAuthenticationUsername`
- **Variable de entorno:** `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME`

### Contraseña requerida para la autenticación de proxy hacia mock-server

La contraseña que lo acompaña.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyAuthenticationPassword`
- **Variable de entorno:** `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD`

### Asignaciones de ProxyPass

Asignaciones de proxy inverso: una petición cuya ruta empieza por un prefijo se reenvía a un destino, con el prefijo
sustituido por la ruta del destino. Se prueban después de las expectativas y de CORS, y antes de que el servidor
adivine un destino de proxy; gana el primer prefijo que coincide.

- **Tipo** arreglo JSON, **valor predeterminado** vacío: ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyPass`
- **Variable de entorno:** `MOCKSERVER_PROXY_PASS`

Cada entrada tiene `pathPrefix` (obligatorio, como `/api/`), `targetUri` (obligatorio, el destino con su ruta, como
`https://inventory-backend:8443/services/`) y `preserveHost` (opcional, `false` por defecto: `true` conserva el `Host`
de la petición en lugar del del destino). Con esos dos, `GET /api/items/42` va a `inventory-backend:8443` por HTTPS como
`GET /services/items/42`.

```bash nocheck
MOCKSERVER_PROXY_PASS='[{"pathPrefix":"/api/","targetUri":"https://inventory-backend:8443/services/"},
  {"pathPrefix":"/auth/","targetUri":"http://auth-server:9090/","preserveHost":true}]' mock-server run -p 1080
```

### Hosts que omiten el proxy

Hosts, separados por comas, a los que el servidor llega directamente, nunca a través de un proxy ascendente, y a los que
nunca hace proxy de una petición sin coincidencia según su `Host`.

- **Tipo** lista, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.noProxyHosts`
- **Variable de entorno:** `MOCKSERVER_NO_PROXY_HOSTS`

- **Proxies ascendentes:** un reenvío, una petición con proxy, un webhook o un mensaje binario a un host listado omite
  `forwardHttpProxy`, `forwardHttpsProxy` y `forwardSocksProxy`, como hacen curl y Java con `no_proxy` y
  `http.nonProxyHosts`. Un reenvío que no nombra host ni puerto se comprueba por su cabecera `Host`. Una conexión directa
  sigue sujeta a [`forwardProxyBlockPrivateNetworks`](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf).
- **Peticiones sin coincidencia:** una cuyo `Host` está listado recibe `404` en lugar de que se le haga proxy.
- **Las entradas** son nombres de host, comparados exactamente (`example.com`); dominios, `*.internal.corp` o
  `.internal.corp`, que coinciden con el nombre y todo lo que hay debajo; o direcciones IP (`192.168.1.1`, `::1`), que
  coinciden solo con un destino dado como esa dirección. Se ignoran las mayúsculas y el puerto. Un `*` solo y los rangos
  CIDR no coinciden con nada. Los nombres no se resuelven, así que para llegar directamente a un host con nombre, lista
  su nombre.
- Se fija al arrancar: un `PUT` con otro valor se ignora con una advertencia, de modo que la API no puede desviar el
  tráfico de un proxy en el que confías para el registro o las comprobaciones de pérdida de datos.

### Ajustar automáticamente la cabecera Host al reenviar

Cuando un reenvío con sobrescrituras o una plantilla de reenvío envía a un `socketAddress` y nada fija la cabecera
`Host`, el servidor la fija al destino, lo que evita el `421 Misdirected Request` de los servicios ascendentes que la
comprueban. Con esto desactivado, se conserva el `Host` original. Un `Host` que la sobrescritura fija explícitamente, o
que cambia una plantilla, se conserva siempre; los cambios hechos por un `requestModifier` se siguen ajustando.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardAdjustHostHeader`
- **Variable de entorno:** `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER`

### Cabecera Host predeterminada para peticiones reenviadas

Una cabecera `Host` para cada petición reenviada, sea cual sea el destino, para un proxy ascendente que enruta por ella.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardDefaultHostHeader`
- **Variable de entorno:** `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER`

### Credenciales para peticiones reenviadas

Añade una cabecera, como `Authorization`, a cada petición que el servidor reenvía o hace pasar por proxy a un host dado, tomando su valor de una variable de entorno. Sirve para un servidor ascendente que necesita un token o una clave de API que no debe aparecer en tus expectativas, plantillas, registros, grabaciones ni en el panel. La propiedad solo nombra las variables; sus valores se leen una vez, al arrancar.

- **Tipo** cadena, **valor predeterminado** vacío: no añade nada
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardCredentialHeadersByHost`
- **Variable de entorno:** `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST`

Una lista separada por comas de entradas `host=Header-Name:ENV_VAR`; separa varias cabeceras de un host con `;`. Añade `:port` tras el host para que la entrada valga solo para ese puerto: sin él, la entrada vale para todos los puertos HTTPS del host, así que indica el puerto siempre que puedas. Una entrada con puerto gana a una sin él. El nombre de una variable solo lleva letras, dígitos y `_` y no empieza por `MOCKSERVER_`. La cabecera sustituye a otra del mismo nombre de la petición.

```sh
MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST='api.example.com:443=Authorization:API_TOKEN;X-Tenant:TENANT_ID'
MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE=JVM
API_TOKEN='Bearer eyJhbGciOi...'
```

- **Solo HTTPS por defecto.** Para enviar una credencial por HTTP sin cifrar, que cualquiera en el camino puede leer, escribe la entrada como `http://host:port=Header-Name:ENV_VAR`; el puerto es obligatorio.
- **Las entradas HTTPS necesitan un servidor ascendente verificado.** No hacen nada, con un aviso al arrancar, salvo que [`forwardProxyTLSX509CertificatesTrustManagerType`](#grupo-de-certificados-de-confianza-de-salida) sea `JVM` (o `CUSTOM` con `forwardProxyTLSCustomTrustX509Certificates`) y `forwardProxyTLSHostnameVerificationEnabled` siga en `true`. Una credencial sale solo por una conexión nueva, creada para esa petición y cerrada después, que confía solo en las raíces de la JVM (o solo en el archivo `CUSTOM`) tal como estaban al arrancar, nunca en la autoridad certificadora del propio servidor, comprueba el nombre del host y no usa TLS 1.0 ni 1.1. Presenta el certificado de cliente de `forwardProxyPrivateKey` y `forwardProxyCertificateChain` si hay uno. Cambiar la configuración de confianza con `PUT /mockserver/configuration` no cambia en qué confían estas conexiones.
- **Qué peticiones reciben la cabecera.** Solo cuando la dirección a la que se envía la petición, su única cabecera `Host` (un nombre de host o dirección IP y un puerto opcional, sin espacios ni caracteres de control) y su ruta (que debe empezar por `/`) encajan con la entrada; nunca en `TRACE` ni `CONNECT`. Los nombres se comparan sin distinguir mayúsculas y sin consulta DNS, así que `localhost` y `127.0.0.1` son distintos; una dirección IPv6 coincide se escriba como se escriba, pero una con zona nunca.
- **Dónde se aplica.** Expectativas de reenvío, peticiones por proxy (también HTTPS descifrado), HTTP/2, actualizaciones a WebSocket, webhooks y callbacks. No se aplica a retransmisiones binarias ni a HTTPS que el servidor no descifra, cuyo contenido no puede cambiar.
- **Nunca se muestra.** Las peticiones reenviadas se registran y graban tal como las recibió el servidor, sin la cabecera, incluso con `redactSecretsInLog` desactivado. Al arrancar se registra qué hosts reciben qué nombres de cabecera, nunca valores, y un aviso por cada entrada ignorada, indicada por su posición (`entry 2 header 1`) y no por su contenido: una entrada mal formada, una variable sin definir o vacía, un valor con salto de línea o con un carácter que no sea ASCII imprimible, o una cabecera que controla el servidor o la conexión (`Host`, `Content-Length`, `Cookie`, `Transfer-Encoding`, `Connection` y similares).
- **Plantillas.** `systemValue` nunca lee una variable nombrada aquí, ni siquiera en una entrada ignorada ni aunque [`templateSystemValueAllowList`](#lista-de-valores-del-sistema-permitidos-en-plantillas) la cubra. Una plantilla que puede usar clases de Java aún puede alcanzar el entorno, así que mientras esto esté definido el arranque avisa si `javascriptAllowedClasses` está definida, se usa `javascriptDisallowedClasses` o `velocityDisallowClassLoading` es `false`; esas tres solo se pueden cambiar antes de arrancar el servidor.
- **Fija al arrancar.** `PUT /mockserver/configuration` la ignora con un aviso y `GET` nunca la devuelve.

Quien pueda crear expectativas o enviar peticiones a través del servidor como proxy puede hacer que envíe peticiones a ese host con la credencial, aunque no pueda leerla: nombra solo hosts a los que pueda llamar cualquiera que use el servidor y mantén autenticado el plano de control. Si el servidor ascendente devuelve la cabecera, el cliente la recibe y queda registrada; una petición HTTP sin cifrar se la entrega a cualquier proxy ascendente del camino; no nombres nunca el host y el puerto del propio servidor.

### Host remoto del proxy

El host al que se reenvía toda petición sin coincidencia (reenvío de puertos), con [`proxyRemotePort`](#puerto-remoto-del-proxy);
la cabecera `Host` pasa a ser este host salvo que se fije [`forwardDefaultHostHeader`](#cabecera-host-predeterminada-para-peticiones-reenviadas).
Una petición `CONNECT` o SOCKS es la excepción: el servidor la tunela hacia sí mismo, y una petición sin coincidencia
dentro va al destino propio del túnel. `mock-server proxy --to <host[:port]>` y `--proxy-to` fijan ambos.

- **Tipo** cadena, **valor predeterminado** ninguno; `localhost` cuando solo se fija el puerto
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyRemoteHost`
- **Variable de entorno:** `MOCKSERVER_PROXY_REMOTE_HOST`

### Puerto remoto del proxy

El puerto del [host remoto](#host-remoto-del-proxy), de `1` a `65535`. Fijarlo activa el reenvío de puertos.

- **Tipo** entero, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyRemotePort`
- **Variable de entorno:** `MOCKSERVER_PROXY_REMOTE_PORT`

## Configuración de autenticación del plano de datos

Credenciales que debe llevar una petición a un endpoint simulado (el plano de datos). Está desactivada por defecto, y es
independiente de la [del plano de control](#configuración-de-autenticación-del-plano-de-control) y de la autenticación de proxy.

Con ella activada, una petición debe cumplir cualquiera de los esquemas fijados abajo (Basic, Bearer, clave de API); una
que no lo hace recibe `401 Unauthorized` antes de comparar ninguna expectativa. Una petición gRPC sin credenciales, un
stream bidireccional o la reflexión del servidor incluidos, recibe el estado gRPC `UNAUTHENTICATED`.

- **Abiertos sea cual sea el ajuste:** las peticiones que el servidor trata como plano de control, las sondas de salud,
  estado y disponibilidad, la comprobación de salud de gRPC (`grpc.health.v1.Health/Check`) y las peticiones `CONNECT`.
  Cualquier otra ruta, incluidas una ruta `/mockserver/...` que el servidor no sirve o `/mockserverfoo`, es un endpoint
  simulado.
- **No cubierto:** la simulación de DNS, ya que una consulta DNS no lleva credenciales.
- **Falla cerrado:** con el interruptor activado y ningún esquema fijado, se rechaza toda petición simulada.

```bash nocheck
MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN=inventory-test-token \
  mock-server run -p 1080
```

### Exigir autenticación en los endpoints simulados

El interruptor de las reglas anteriores.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneAuthenticationRequired`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED`

### Usuario de autenticación básica del plano de datos

El nombre de usuario que exige HTTP Basic. Basic está activado cuando el usuario y la contraseña están fijados.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneBasicAuthenticationUsername`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME`

### Contraseña de autenticación básica del plano de datos

La contraseña que exige HTTP Basic.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneBasicAuthenticationPassword`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD`

### Realm de autenticación básica del plano de datos

El realm en el desafío `WWW-Authenticate: Basic realm="..."` de un `401`, cuando Basic está fijado.

- **Tipo** cadena, **valor predeterminado** `MockServer`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneBasicAuthenticationRealm`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM`

### Token de autenticación Bearer del plano de datos

El token que debe llevar una petición como `Authorization: Bearer <token>`. Bearer está activado cuando se fija.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneBearerAuthenticationToken`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN`

### Nombre de la cabecera de clave de API del plano de datos

La cabecera que lleva una clave de API, como `X-API-Key`. Las claves de API están activadas cuando la cabecera y el
valor están fijados.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneApiKeyAuthenticationHeader`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER`

### Valor de la clave de API del plano de datos

El valor que debe tener esa cabecera.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dataPlaneApiKeyAuthenticationValue`
- **Variable de entorno:** `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE`

## Configuración del proxy de streaming

Cómo retransmite el servidor las respuestas en streaming, como los server-sent events de un LLM, y las funciones de IA
que llaman a un modelo real. [Inspeccionar el tráfico de agentes de IA](ai-traffic-inspection.md) las muestra en uso.

### Respuestas en streaming activadas

Retransmite al cliente una respuesta ascendente en streaming según llega, en lugar de recogerla entera primero, de modo
que las API en streaming sigan siendo ágiles a través del servidor. Una respuesta cuenta como en streaming por su
`Content-Type` (`text/event-stream`, `application/vnd.amazon.eventstream`, `application/x-ndjson`), o cuando la petición
pide un stream (`Accept: text/event-stream`, un cuerpo JSON con `"stream": true`, una llamada Gemini
`:streamGenerateContent`). Se aplica a toda respuesta con proxy, de cualquier host. Una respuesta chunked sin ninguna de
estas señales se recoge como de costumbre. Con esto desactivado, toda respuesta con proxy se recoge entera.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.streamingResponsesEnabled`
- **Variable de entorno:** `MOCKSERVER_STREAMING_RESPONSES_ENABLED`

### Captura máxima del cuerpo de una respuesta en streaming

Cuántos bytes de una respuesta en streaming conserva el registro de eventos, para el inspector de tráfico del panel y la
API de recuperación. El cliente recibe siempre el stream entero; superado el límite, el cuerpo registrado se recorta y la
respuesta se marca con `x-mockserver-stream-truncated: true`. Súbelo para conservar completions de LLM de más de 256 KB.

- **Tipo** entero (bytes), **valor predeterminado** `262144` (256 KB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxStreamingCaptureBytes`
- **Variable de entorno:** `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES`

### Tamaño máximo del almacén de respuestas de OpenAI

Un mock `OPENAI_RESPONSES` conserva cada respuesta que devuelve, en streaming o no, para que un cliente pueda continuar
con `previous_response_id` u obtenerla de nuevo con `GET /v1/responses/{id}`. Cada respuesta conservada contiene los
`tools`, `instructions` y `metadata` de la petición, que se acumulan en un agente que envía definiciones de herramientas
grandes en cada turno. Esto limita su memoria estimada: superado, salen primero las usadas menos recientemente, aunque
la última siempre se conserva, y una descartada ya no se puede encadenar ni obtener. Se conservan como máximo 10 000 sea
cual sea el valor; `0` limita solo por ese número. Una petición con `"store": false` nunca se conserva. Se puede cambiar
mientras el servidor se ejecuta.

- **Tipo** entero (bytes), **valor predeterminado** según la memoria: una veinteava parte del heap supuesto (unos 50 MB para un heap de 1 GB)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxOpenAiResponsesSizeInBytes`
- **Variable de entorno:** `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES`

### Backend LLM en tiempo de ejecución (opcional)

Algunas funciones llaman a un LLM real que ejecutas tú: la detección de deriva que reproduce fixtures grabados contra el
proveedor real, la coincidencia semántica exploratoria y el resumen en lenguaje natural de
`PUT /mockserver/explain?narrate=true` ([Solución de problemas de coincidencia](troubleshooting-matching.md)). Están
desactivadas hasta que se fija un backend, y fallan cerradas: un backend que agota el tiempo o da error deja la función
como si no estuviera fijada, con una línea de registro. Un modelo real nunca está en la ruta de coincidencia ni de
aserción.

Un backend viene de, por orden de sencillez:

1. **Las variables propias de los proveedores.** Si `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` u
   `OLLAMA_HOST` está fijada, tal como la lee el SDK de cada proveedor, el servidor encuentra el backend por sí mismo.
2. **Un backend predeterminado**, fijado con las propiedades de abajo.
3. **Backends con nombre** en un archivo JSON, [`llmBackendsConfig`](#backend-llm-en-tiempo-de-ejecución-opcional), para
   configuraciones con varios backends o avanzadas.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | cadena | ninguno | El proveedor del backend predeterminado: `ANTHROPIC`, `OPENAI`, `OPENAI_RESPONSES`, `GEMINI`, `AZURE_OPENAI`, `OLLAMA` o `BEDROCK`. Ollama no necesita clave y se ejecuta en local. |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | cadena (secreto) | ninguno | La clave del backend predeterminado; enmascarada dondequiera que se muestre la configuración. |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | cadena | el predeterminado del proveedor | El modelo, como `gpt-4o`, `claude-sonnet-4-5` o un modelo descargado en Ollama. |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | cadena (URL) | el endpoint del proveedor | Otro endpoint: un Ollama local, un gateway compatible con OpenAI. `AZURE_OPENAI` no tiene uno estándar y no envía nada sin él (`https://my-resource.openai.azure.com`). |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | cadena (ruta, o JSON) | ninguno | Los backends con nombre: la ruta de un archivo JSON, o el propio JSON. |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | entero (milisegundos) | `30000` | Cuánto puede tardar cada llamada a un backend; el `timeoutMillis` propio de un backend en `llmBackendsConfig` prevalece. Un tiempo agotado deja la función como si no estuviera fijada, sin hacer nunca fallar la petición simulada. Súbelo para un modelo en una CPU. |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | booleano | `false` | Permite que el predicado de conversación `semanticMatch` pregunte a un modelo real si la intención coincide. No es determinista: úsalo para explorar, nunca para condicionar CI. Necesita un backend. |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | booleano | `false` | Permite que `PUT /mockserver/explain?narrate=true` y `explainUnmatched` envíen la explicación, sin credenciales, al backend y devuelvan junto a ella su breve resumen. Desactivado, ninguna explicación sale del servidor ni siquiera con un backend fijado. |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | booleano | `false` | Rellena `prompt_tokens` y `completion_tokens` aproximados para una completion simulada que no tiene `usage`, estimados a partir del texto con una heurística simple, no con el recuento de facturación de un proveedor. Una completion con `usage` nunca se cambia. |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | entero | `262144` | La mayor cantidad de números que puede contener una respuesta de embedding simulada (entradas × dimensiones, × los tipos de embedding de Cohere; cuatro veces más con `encoding_format: "base64"`). Más recibe `400` en el formato de error del proveedor. El valor predeterminado mantiene una respuesta en torno a 5,6 MB; un lote de 1000 entradas con 1536 dimensiones necesita `384000`. |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | entero (caracteres) | `1048576` | La entrada más larga que un embedding `deterministicFromInput` convierte en vector; una más larga recibe `400` en el formato de error del proveedor. Construir el vector ocupa memoria según la longitud del texto (unos 175 MB para 1 048 576 caracteres de palabras todas distintas). El valor predeterminado está por encima del límite de entrada única de cualquier proveedor real. Los embeddings aleatorios no tienen límite. |

```properties
mockserver.llmProvider=OLLAMA
mockserver.llmRequestTimeoutMillis=15000
```

**Cambiar el endpoint en tiempo de ejecución borra la clave.** Un `PUT /mockserver/configuration` que cambia
`llmBaseUrl`, o cambia `llmProvider` mientras `llmBaseUrl` está vacío, sin un nuevo `llmApiKey` en la misma petición,
borra la clave y registra una advertencia, de modo que una clave nunca va a un endpoint para el que no se fijó. El
`***REDACTED***` que devuelve un `GET` no cuenta como clave.

**`llmBackendsConfig` y sus claves.** Dada una ruta, la ruta se muestra como fijada y las claves permanecen en el
archivo, que el servidor nunca devuelve. Dado el propio JSON, cada `apiKey` se lee de vuelta como `***REDACTED***` y el
resto se muestra; un valor que contiene JSON pero no es exactamente un documento se enmascara entero. Reenviar un
documento enmascarado es seguro. Renombrar o reordenar un backend cuya clave solo viste enmascarada, o cambiar su
`baseUrl` o `provider` con la clave aún enmascarada, no aplica nada del documento y registra una advertencia: envía la
clave real de ese backend con el cambio.

### Grabación y reproducción de fixtures LLM (VCR)

Grabar tráfico de LLM y de MCP en archivos de fixtures que puedes confirmar en el repositorio, y reproducirlo, con las
herramientas MCP [`record_llm_fixtures`](mcp-tools.md#record_llm_fixtures) y
[`load_expectations_from_file`](mcp-tools.md#load_expectations_from_file).

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | lista de nombres de campo JSON | vacío | Campos cuyos valores se censuran en los cuerpos grabados, además de las cabeceras que siempre se censuran: `api_key,password,token`. |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | booleano | `false` | Cargar un fixture añade un comodín de baja prioridad por ruta de cassette, de modo que una petición con la que no coincide ninguna grabación recibe `599` en lugar de pasar de largo: las llamadas no grabadas se notan en las pruebas. El parámetro `strict` de la herramienta lo fija por llamada. |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | entero | `200` | El mayor número de llamadas LLM capturadas que toma un informe o resumen de optimización (`GET /mockserver/llm/optimisationReport`, la herramienta `export_optimisation_report`); se conservan las más recientes. |

### Detección de deriva

Si el servidor compara las respuestas reenviadas con los mocks de las mismas peticiones, para notar cuándo el servicio
real se ha alejado de ellos. [Detección de deriva](drift-detection.md) explica los registros.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | booleano | `true` | El interruptor. Desactivado, se omiten la comparación y su pequeño coste por petición. El análisis se ejecuta en segundo plano y es de mejor esfuerzo: las respuestas que llegan más rápido de lo que se pueden analizar se omiten, no se encolan, y se cuentan en `mock_server_dropped_drift_analyses`. |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | número, de `0.0` a `1.0` | `1.0` | La proporción de respuestas reenviadas que se analizan: `0.1` es una de cada diez. Los valores fuera del rango se llevan al límite más cercano. |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | booleano | `false` | Con un [backend LLM en tiempo de ejecución](#backend-llm-en-tiempo-de-ejecución-opcional), añade a cada registro de deriva una gravedad (`BREAKING`, `WARNING`, `INFORMATIONAL`) y una explicación de una frase del modelo; sin el backend, los registros conservan sus datos estructurales. |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | entero (milisegundos) | `0` (desactivado) | Un registro de deriva `PERFORMANCE` siempre que el tiempo de respuesta p95 de una expectativa, sobre sus últimas 100 respuestas, supere esto. |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | booleano | `false` | Envía con `POST` cada deriva de gravedad suficiente a `driftAlertWebhookUrl`, para que un trabajo de CI o un bot de chat reaccione sin sondear `GET /mockserver/drift`. De mejor esfuerzo: un endpoint lento o que falla no cambia nada más. |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | cadena (URL) | vacío: sin webhook | Adónde va la alerta. El cuerpo es `{"event":"mockserver.drift.alert","epochTimeMs":...,"severity":...,"drift":{...}}`. |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | `BREAKING`, `WARNING` o `INFORMATIONAL` | `BREAKING` | La menor gravedad que alerta; `INFORMATIONAL` alerta en toda deriva. Sin análisis semántico, la gravedad viene del tipo de deriva: el estado y un esquema eliminado o cambiado son `BREAKING`, las cabeceras `WARNING`, las adiciones `INFORMATIONAL`. |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | entero (milisegundos) | `60000` | La misma deriva (expectativa, tipo y campo) alerta como máximo una vez por ventana. |

### Registro de auditoría del plano de control

Un registro acotado, solo de adición y en memoria, de los cambios hechos a través del plano de control (crear o borrar
expectativas, etc.): quién cambió qué, cuándo y desde dónde, para un servidor que comparte un equipo. No es un registro
de tráfico: no guarda cabeceras ni cuerpos, solo la estructura de la llamada sin secretos y un resumen breve («Created or
updated expectations»). Un reinicio lo vacía salvo por el registro del propio reinicio. Léelo con
`GET /mockserver/audit` (`?limit=<n>`, 200 por defecto, como máximo 1000). La pestaña Audit Trail del panel muestra si
está activado, pero no puede activarlo.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | booleano | `false` | Registra cada cambio autorizado. Se fija al arrancar: un `PUT` no puede cambiarlo, de modo que quien llama no pueda desactivarlo para ocultar lo que hace después. |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | entero | `1000` | Cuántas entradas se conservan; la más antigua sale primero. Se lee al arrancar. |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | booleano | `false` | Registra también las llamadas de solo lectura (`GET`, `/retrieve`, `/verify`). |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | cadena (ruta) | vacío: sin archivo | Añade además cada entrada como una línea JSON a este archivo, un rastro que sobrevive a reinicios y restablecimientos. Los directorios que faltan se crean; el archivo solo crece, así que rótalo con `logrotate` o similar. Si no se puede escribir, se registra una advertencia y se abandona el archivo; las peticiones y el registro en memoria nunca se ven afectados. Se fija al arrancar. |

### Autenticación OIDC del plano de control

Exige que las llamadas al plano de control lleven un token Bearer OIDC (`Authorization: Bearer <jwt>`) emitido por tu
proveedor de identidad, de modo que solo sus titulares puedan leer o cambiar el estado del servidor. El servidor
comprueba la firma contra el JWKS del proveedor, el emisor y/o la audiencia (al menos uno debe estar fijado), y los
ámbitos requeridos si los hay; el `sub` del token pasa a ser el principal en el [registro de
auditoría](#registro-de-auditoría-del-plano-de-control). El tráfico simulado no se ve afectado. Todos los ajustes OIDC se fijan al
arrancar: un `PUT` no puede desactivar la autenticación ni confiar en otro proveedor. [Autenticación del plano de
control](control-plane-auth.md) lo combina con los demás métodos.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | booleano | `false` | El interruptor. |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | cadena (URL) | vacío | El `iss` esperado; sin URI de JWKS, las claves se encuentran a través de su `/.well-known/openid-configuration`. |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | cadena (URL) | vacío: se encuentra a partir del emisor | Dónde están las claves de firma; `https` para un host remoto. |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | cadena | vacío | El `aud` esperado. |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | lista, por comas o espacios | vacío: cualquier token válido | Ámbitos que debe tener el token: `mockserver.write,mockserver.read`. |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | cadena | `scope` | La claim que contiene los ámbitos, como `roles`. |

### Autorización del plano de control

Roles para las llamadas al plano de control, a partir de los ámbitos o grupos de un principal que [OIDC](#autenticación-oidc-del-plano-de-control)
ha verificado: `read`, `mutate` y `admin`, cada uno incluye al anterior. Las lecturas (retrieve, verify, diff y todo
`GET`) necesitan `read`; todo lo demás (crear expectativas, clear, reset) necesita `mutate`. Ambos ajustes se fijan al
arrancar, de modo que quien llama no pueda desactivarlo ni concederse un rol.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | booleano | `false` | El interruptor. Desactivado, una llamada autenticada no se comprueba más. |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | lista de `scope=role` | vacío | `platform-admins=admin,qa-team=mutate,viewers=read`. Gana el rol más alto entre los ámbitos de un principal. A un principal sin ámbito asignado se le rechaza todo cambio, y toda lectura salvo que un rol se asigne: los rechazos responden `403` con `Forbidden for control plane` (el motivo se registra, no se envía) y se auditan con `outcome=FORBIDDEN`. |

### Puntos de interrupción interactivos

Pausa los intercambios con proxy o reenviados en una petición (antes de reenviar), una respuesta (del servicio
ascendente), una trama de stream o una trama entrante de una conexión bidireccional, para que los inspecciones, cambies,
continúes o canceles por el WebSocket de callbacks o en el panel. Se activan registrando un comparador con
`PUT /mockserver/breakpoint/matcher`, y no cuestan nada mientras no haya ninguno registrado. Un intercambio retenido no
ocupa ningún hilo mientras espera. [Puntos de interrupción interactivos](interactive-breakpoints.md) tiene la API.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | entero (milisegundos) | `30000` | Cuánto tiempo puede retenerse un intercambio o una trama antes de continuar por sí solo; un valor para los cuatro tipos. |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | entero | `50` | El mayor número de intercambios retenidos a la vez, peticiones y respuestas juntas; superado, los nuevos pasan directamente. |

### Cortacircuitos de parada automática del caos

Una parada de seguridad para los [experimentos de caos](chaos-testing.md) por servicio: cuenta los fallos destructivos
que inyectan los perfiles de caos (`error` 5xx, `drop`, `quota`) sobre una ventana deslizante y, superado el umbral,
desactiva todos los perfiles activos por servicio. Los fallos `latency`, `slow`, `truncate`, `malformed` y `graphql` no
cuentan, de modo que un experimento solo de latencia nunca se detiene. Una parada fija `mock_server_active_service_chaos`
en `0` y suma uno a `mock_server_chaos_auto_halt_total`.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | booleano | `false` | El interruptor; desactivado, no cuesta nada. |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | entero | `50` | Fallos destructivos en la ventana que detienen el caos. |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | entero (milisegundos) | `60000` | La ventana. |

Por ejemplo, detenerse tras más de 20 errores en 30 segundos: `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true`,
`MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20`, `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000`.

### Máximo de cuotas con nombre de limitación de tasa

El `rateLimit` de una expectativa responde `429 Too Many Requests`, con las cabeceras `Retry-After` y `X-RateLimit-*`,
cuando sus peticiones superan un límite; cada límite con nombre, o cada expectativa sin nombre, mantiene un contador.
Esto limita cuántos contadores mantiene el servidor. Superado el tope, una petición que necesitaría un contador nuevo se
deja pasar, de modo que muchos nombres no pueden ni agotar la memoria ni empezar a limitar inesperadamente.

- **Tipo** entero, **valor predeterminado** `10000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.rateLimitMaxNamedQuotas`
- **Variable de entorno:** `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS`

Dos límites en el servicio de inventario, una ventana fija de 100 peticiones por minuto y un token bucket de 20 que se
rellena a 5 por segundo:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\":\"42\",\"inStock\":7}" },
  "rateLimit": {
    "name": "inventory-account", "algorithm": "fixed_window", "limit": 100, "windowMillis": 60000, "retryAfter": "60"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory" },
  "httpResponse": { "statusCode": 200, "body": "[]" },
  "rateLimit": { "algorithm": "token_bucket", "burst": 20, "refillPerSecond": 5 }
}
```

### Fallos del ciclo de vida de la conexión y simulación de expulsión

Fallos que imitan un servidor que muere o se apaga: un reinicio en mitad de una respuesta (`resetMidResponse`), un cierre
lento (`slowCloseDelay`) y un `GOAWAY` de HTTP/2 (`http2GoAway`), registrados con `PUT /mockserver/tcpChaos`; y una
simulación de expulsión (`PUT /mockserver/preemption`), en la que el servidor se acordona a sí mismo: las nuevas
peticiones del plano de datos se rechazan (HTTP/1.1 recibe `503` con `Retry-After` y `Connection: close`, HTTP/2 un
`GOAWAY`) mientras las que están en vuelo se drenan, como en un drenado de nodo de Kubernetes o una recuperación de
instancia Spot. Nunca detiene el servidor, y el plano de control nunca se acordona.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | booleano | `true` | El interruptor de estos fallos y del acordonamiento. Nada cambia en la ruta de respuesta hasta que se registra un fallo; desactivado, ninguno se aplica nunca. |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | entero (milisegundos) | `86400000` (24 horas) | Un techo para la ventana de drenado de una simulación y para el TTL de su interruptor de hombre muerto, de modo que un valor erróneo no pueda acordonar el servidor durante más tiempo. |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | booleano | `true` | Cuenta un reinicio a mitad de respuesta como fallo destructivo para la [parada automática](#cortacircuitos-de-parada-automática-del-caos). `GOAWAY` y el acordonamiento `503` nunca cuentan. |

### Veredictos de SLO

Guarda una muestra (latencia, si hubo error o no, ámbito, host) de cada viaje de ida y vuelta reenviado, de modo que
`PUT /mockserver/verifySLO` pueda juzgar con ellas objetivos como «p95 por debajo de 500 ms» o «tasa de errores por
debajo del 1 %» y responder `PASS`, `FAIL` o `INCONCLUSIVE`. No necesita [métricas](#activar-métricas). Con el seguimiento
desactivado, `verifySLO` responde `403`; un `400` significa que los objetivos están mal formados.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | booleano | `false` | El interruptor; desactivado, la ruta de reenvío no registra nada. |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | entero (milisegundos) | `600000` (10 minutos) | La mayor antigüedad que puede tener una muestra, contada desde la más reciente. |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | entero | `50000` | El mayor número de muestras que se conservan; la más antigua sale primero. |

### Generación de carga

Permite que el servidor genere carga contra un destino a partir de [escenarios de carga](load-injection.md) con nombre:
se registran con `PUT /mockserver/loadScenario` (que no los ejecuta), se inician por nombre, varios a la vez y cada uno
con un retraso opcional, con `PUT /mockserver/loadScenario/start`, se siguen con `GET /mockserver/loadScenario` y
`GET /mockserver/loadScenario/{name}` y se detienen con `PUT /mockserver/loadScenario/stop`. Los pasos de un escenario
se ejecutan a través de etapas que mantienen o aumentan usuarios virtuales (`VU`, modelo cerrado) o una tasa de llegada
(`RATE`, modelo abierto), o hacen una pausa; las rampas siguen una curva `LINEAR`, `QUADRATIC` o `EXPONENTIAL`, y las
plantillas varían cada iteración (`$iteration.index`). El tráfico alimenta las muestras que juzga `verifySLO`.

Registrar está siempre permitido; iniciar responde `403` hasta que la generación de carga esté activada, de modo que el
servidor nunca genera tráfico sin que se le pida. Incluso entonces, los topes de abajo y los límites en vivo de
peticiones en vuelo y por segundo impiden que un escenario sobrecargue el servidor.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | booleano | `false` | Permite iniciar ejecuciones. |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | entero | `50` | El mayor número de usuarios virtuales que puede manejar un escenario; un perfil que pide más se rechaza. |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | entero | `200` | El mayor número de peticiones sin responder, aplicado en vivo para que un destino lento no pueda acumular trabajo. |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | entero | `500` | El mayor número de peticiones enviadas por segundo, aplicado en vivo mediante un token bucket. |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | entero (milisegundos) | `3600000` (1 hora) | La mayor duración que puede tener un escenario; un perfil más largo se rechaza. |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | entero | `50` | El mayor número de pasos en un escenario. |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | número | `5000.0` | La mayor tasa de llegada, en iteraciones por segundo, que puede pedir una etapa `RATE`. |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | entero | `20` | El mayor número de etapas en un perfil; una forma con nombre cuenta las etapas en que se expande (cada paso de `STAIRS` es una), y nunca se expande por encima de 10 000. |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | entero | `10` | El mayor número de escenarios pendientes o en ejecución a la vez; un inicio que lo supera se rechaza. Registrar no tiene límite. |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | booleano | `true` | Se lee y se informa, y no cambia nada: las peticiones que envía un escenario nunca son entradas del registro del servidor emisor, y un escenario dirigido al propio puerto del servidor se recibe como cualquier petición y se registra, sea cual sea el valor. |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | cadena (ruta) | vacío | Un arreglo JSON de escenarios que se registran al arrancar, en estado `LOADED` y listos para iniciarse por nombre. |

### Métricas de tokens y coste de LLM

Con las [métricas](#activar-métricas) activadas, lee el uso de tokens de las respuestas de LLM reenviadas y lo cuenta en
`mock_server_llm_input_tokens`, `mock_server_llm_output_tokens` y `mock_server_llm_cost_usd`, etiquetados por `provider`
y `model`. El coste sale de los precios publicados por los proveedores: una estimación, no una factura. Es la misma
lectura que usan los spans GenAI, hecha incluso con el trazado desactivado.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | booleano | `false` | El interruptor; desactivado, no se leen los cuerpos reenviados para obtener el uso. |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | número (dólares estadounidenses) | `-1.0` (desactivado) | Un presupuesto para el coste de todas las completions de LLM, simuladas y reenviadas. Una vez superado, todo reenvío de LLM (expectativas de reenvío, continuaciones de puntos de interrupción, proxy sin coincidencia, rutas `proxyPass`) recibe `429`; los demás reenvíos continúan. Un valor negativo, vacío o mal formado nunca bloquea. Los disparos se muestran en los Circuit Breakers del panel y en `mock_server_llm_cost_budget_tripped`; un reinicio los borra. |

Una llamada en streaming se cuenta cuando termina su stream, a partir del uso que el proveedor informa en él; un stream
sin uso no se cuenta y registra una advertencia (OpenAI Chat Completions lo informa solo cuando el cliente fija
`stream_options.include_usage`). Las llamadas a través de rutas `proxyPass` se bloquean una vez superado el presupuesto
pero todavía no se cuentan para él. [Simulación de respuestas LLM](llm-response-mocking.md) trata el presupuesto.

### Contadores de coincidencias por expectativa

Con las [métricas](#activar-métricas) activadas, cuenta cada vez que una expectativa responde a una petición, como
`mock_server_expectation_matched_total{expectation_id="..."}`, para mostrar qué expectativas se usan y cuáles nunca. Cada
expectativa añade un valor de etiqueta, así que las series crecen con las expectativas: bien en CI, y conviene pensarlo
en un servidor de larga ejecución con muchas.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.perExpectationMetricsEnabled`
- **Variable de entorno:** `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED`
- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.perExpectationMetrics`
- **Variable de entorno:** `MOCKSERVER_PER_EXPECTATION_METRICS`

El segundo nombre es una grafía más antigua del mismo interruptor.

### Censurar secretos en las expectativas grabadas

Enmascara las cabeceras de credenciales (`Authorization`, `Cookie`, `Set-Cookie`, `x-api-key`, `api-key`), las cookies y
las credenciales de la consulta con `***REDACTED***` en las expectativas grabadas del tráfico con proxy, dondequiera que
se recuperen: como JSON, como código de cliente generado y en los archivos escritos en disco. Una grabación enmascarada
ya no se puede reproducir contra un servicio ascendente que necesita la credencial: actívalo para compartir o guardar
grabaciones, déjalo desactivado para reproducir contra un servicio ascendente protegido.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.redactSecretsInRecordedExpectations`
- **Variable de entorno:** `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS`

### Deduplicar las expectativas grabadas

Cuando se recuperan las expectativas grabadas (como JSON, como código o persistidas), reúne las peticiones que difieren
solo por un id en la ruta (`/inventory/41`, `/inventory/42`) en una expectativa con plantilla (`/inventory/{id}`). Es
prudente: nunca fusiona expectativas cuyas respuestas difieren, nunca amplía un id grabado único y conserva el orden.
Las propias entradas grabadas no cambian. También activa [`templatizeRecordedValues`](#convertir-en-plantilla-los-valores-grabados).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.deduplicateRecordedExpectations`
- **Variable de entorno:** `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS`

### Convertir en plantilla los valores grabados

Con [`deduplicateRecordedExpectations`](#deduplicar-las-expectativas-grabadas) activado, convierte además en comparadores
los valores que parecen volátiles, de modo que una grabación coincida con el tráfico de la siguiente ejecución: en los
parámetros de consulta, las cabeceras y los cuerpos JSON, los UUID, los ids numéricos largos, las fechas y fechas-hora
ISO-8601, las marcas de tiempo en milisegundos de época, los JWT y los tokens opacos largos pasan a ser una regex (`.+`
en una consulta o cabecera, un marcador `${json-unit.regex}` en un cuerpo JSON). Las cabeceras de credenciales y de
correlación (`Authorization`, `Cookie`, `x-api-key`, …) se generalizan siempre. Las cadenas cortas, las palabras, los
booleanos, los números pequeños (un tamaño de página, un estado) y los tipos de contenido habituales quedan como se
grabaron. Sin deduplicación no hace nada.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.templatizeRecordedValues`
- **Variable de entorno:** `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES`

### Directorio de archivos de cuerpos grabados

Dónde van los cuerpos de respuesta grandes cuando las expectativas grabadas se recuperan con
`extractBodiesLargerThan=<bytes>`: cada cuerpo mayor se guarda bajo un hash de su contenido, y la expectativa apunta al
archivo, de modo que las grabaciones siguen siendo pequeñas. Mientras está vacío, esa recuperación responde `400`. Los
archivos se escriben solo aquí, nunca donde diga la llamada; el directorio se crea si no existe. Usa un directorio
propio: un archivo con el mismo nombre se reutiliza o se sustituye, y el servidor nunca borra estos archivos. Se fija
antes del arranque; `PUT /mockserver/configuration` lo ignora con una advertencia.

- **Tipo** cadena (directorio), **valor predeterminado** vacío: desactivado
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.recordedBodyFilesDirectory`
- **Variable de entorno:** `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY`

Los cuerpos se escriben tal como se grabaron, secretos incluidos:
[`redactSecretsInRecordedExpectations`](#censurar-secretos-en-las-expectativas-grabadas) enmascara cabeceras, cookies y
parámetros de consulta, no cuerpos. Mantén el directorio privado y revisa los archivos antes de compartirlos.

### Censurar secretos en el registro de eventos y el panel

Enmascara las credenciales con `***REDACTED***` dondequiera que se muestre el registro de eventos: la consola, los
registros recuperados y las peticiones grabadas en todos los formatos (HAR y cURL incluidos), el panel, las
explicaciones de discrepancias y los mensajes de fallo de verificación. Cubre las cabeceras `Authorization`,
`Proxy-Authorization`, `Cookie`, `Set-Cookie`, `x-api-key` y `api-key`, los valores de cookies, las credenciales de la
consulta (`?key=`, `access_token`), los campos de cuerpo JSON listados en
[`fixtureBodyRedactFields`](#grabación-y-reproducción-de-fixtures-llm-vcr), los mensajes de error y el archivo de la [captura a
disco](#persistir-las-peticiones-grabadas-en-disco-ndjson).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.redactSecretsInLog`
- **Variable de entorno:** `MOCKSERVER_REDACT_SECRETS_IN_LOG`

- El enmascarado se hace cada vez que se muestra el registro, así que también cubre las peticiones grabadas antes de
  activarlo; las líneas de consola y los archivos ya escritos no se reescriben.
- La coincidencia y la verificación siguen viendo los valores reales: nada de qué expectativa coincide cambia.
- Cuando un texto cita una credencial (una explicación de discrepancia), se enmascara cada aparición del valor, de modo
  que un valor corto o común puede enmascarar el mismo texto en otro lugar de ese mensaje. Los valores de más de 4096
  caracteres, o pasados los primeros 10 000 valores o 262 144 caracteres de una entrada, se enmascaran solo en su propio
  campo, con una advertencia única.
- Cuesta CPU cada vez que se muestra el registro: recuperar 2000 entradas con proxy tardó unas 1,6 veces más, y un
  fallo de verificación que lista 10 000 peticiones unas 2,5 veces.

Activa también [`redactSecretsInRecordedExpectations`](#censurar-secretos-en-las-expectativas-grabadas) para enmascarar los
secretos en todos los lugares donde se pueden ver.

### Registrar el tráfico de red en bruto

Se acepta y no tiene efecto: el servidor no escribe tráfico en bruto en su consola, con esto activado o desactivado. Se
fija antes del arranque (`PUT /mockserver/configuration` lo rechaza). Para ver lo que envió un cliente, recupera las
peticiones grabadas o las `LOG_ENTRIES` del registro de eventos ([Depuración](debugging.md)), o captura el tráfico fuera
del servidor con `tcpdump` o un proxy delante de él.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.logRawNetworkTraffic`
- **Variable de entorno:** `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC`

## Configuración de la analítica del panel

El panel puede enviar eventos de uso anónimos a una instancia de PostHog que ejecutes tú. No envía nada salvo que se
fijen a la vez un endpoint y una clave, y la imagen no fija ninguno. [Privacidad del panel](dashboard-privacy.md) lista
lo que se enviaría y todas las formas de desactivarlo.

### Analítica del panel activada

El interruptor de apagado: `false` impide que el código de analítica se cargue siquiera, sin petición, sin eventos y sin
aviso de consentimiento, sea lo que sea que esté fijado. `true` por sí solo no hace nada sin un endpoint y una clave.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dashboardAnalyticsEnabled`
- **Variable de entorno:** `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED`

### Endpoint de la analítica del panel

La URL base de tu instancia de PostHog (su `api_host`, como `https://posthog.example.com`). Vacío, la analítica está
desactivada; el servidor nunca recurre a la nube de PostHog. Se fija antes del arranque: un `PUT` no puede cambiarlo, de
modo que quien llama no pueda enviar a otro lugar los eventos de todos los espectadores del panel.

- **Tipo** cadena (URL), **valor predeterminado** vacío: analítica desactivada
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dashboardAnalyticsEndpoint`
- **Variable de entorno:** `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT`

### Clave de la analítica del panel

La clave del proyecto de PostHog, de solo escritura, para esa instancia. Vacía, la analítica está desactivada. Llega al
panel en el navegador con la configuración, y solo puede enviar eventos, no leerlos.

- **Tipo** cadena, **valor predeterminado** vacío: analítica desactivada
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dashboardAnalyticsKey`
- **Variable de entorno:** `MOCKSERVER_DASHBOARD_ANALYTICS_KEY`

### Distribución de la analítica del panel

Qué compilación del servidor envió un evento, como la `distribution` de cada evento `app_open`: `docker-standard`,
`docker-graaljs`, `docker-clustered`, `docker-http3`, `helm` o `binary`; cualquier otro valor se envía como `unknown`. La
imagen fija `docker-standard` (`docker-clustered` para su compilación en clúster) y el chart de Helm `helm`; no hace
falta fijarla.

- **Tipo** cadena, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dashboardAnalyticsDistribution`
- **Variable de entorno:** `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION`

### OpenTelemetry (métricas, spans de GenAI y contexto de traza)

Exporta a un colector de OpenTelemetry por OTLP (HTTP y protobuf), en partes que están desactivadas por defecto y fallan
con suavidad: un error al arrancar registra una línea y nunca detiene el servidor ni toca una respuesta.
[Observabilidad](observability.md) lista lo que se exporta.

**Métricas** envía las métricas del servidor (peticiones, coincidencias, acciones, los contadores de LLM y de caos) a
OTLP, junto al endpoint de Prometheus o en su lugar; leen los mismos valores, de modo que ambas vistas coinciden. Las
métricas de proceso son las de OpenTelemetry (`process.cpu.time`, `process.memory.usage`, `process.thread.count` y el
resto). **Los spans de GenAI** emiten un span por cada completion de LLM que el servidor responde o reenvía, siguiendo
las convenciones semánticas de GenAI: proveedor (`gen_ai.system`, hallado a partir del host de destino al reenviar),
modelo, uso de tokens y motivo de finalización. Ninguno añade instrumentación automática. **El contexto de traza** lee
el `traceparent` y el `tracestate` de W3C de las peticiones entrantes.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | booleano | `false` | Envía métricas. |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | entero (segundos) | `60` | Cada cuánto. |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | `cumulative` o `delta` | `cumulative` | Cómo se informan los contadores y los histogramas: totales acumulados o cambios desde el último envío. `delta` conviene a backends como New Relic, que entonces guardan menos series. Prometheus es siempre acumulativo; otro valor significa `cumulative`. |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | booleano | `false` | Emite spans de GenAI. |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | cadena (URL) | vacío: `OTEL_EXPORTER_OTLP_ENDPOINT`, si no `http://localhost:4318` | La URL base del colector; se añaden `/v1/metrics` y `/v1/traces`. En blanco cuenta como no fijado. |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | booleano | `false` | Copia el `traceparent` (y el `tracestate`) de la petición en la respuesta simulada, para correlacionar pares en una traza distribuida. |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | booleano | `false` | Da a una petición sin `traceparent` un nuevo id de traza aleatorio. |

```bash nocheck
MOCKSERVER_OTEL_METRICS_ENABLED=true MOCKSERVER_OTEL_TRACES_ENABLED=true \
MOCKSERVER_OTEL_ENDPOINT=http://otel-collector:4318 mock-server run -p 1080
```

### Prometheus remote write (envío de métricas)

Envía las series que sirve `/mockserver/metrics`, todo el registro, a un endpoint de remote-write de Prometheus a
intervalos, para pods de corta vida y configuraciones sin scraper: Prometheus con `--web.enable-remote-write-receiver`,
Grafana Cloud y Mimir, New Relic, VictoriaMetrics, Thanos Receive. Siempre acumulativo. Está desactivado por defecto y
falla con suavidad: un envío fallido registra una línea. Las credenciales nunca se registran.

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | booleano | `false` | Envía. |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | cadena (URL) | vacío | Adónde hacer `POST`, como `http://prometheus:9090/api/v1/write`. Vacío con el envío activado registra una advertencia y no envía nada. |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | `v1` o `v2` | `v1` | `v2` (Remote-Write 2.0) internaliza las etiquetas y lleva metadatos; úsalo solo si el receptor lo admite. Otro valor significa `v1`. |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | entero (segundos) | `60` | Cada cuánto; al menos `1`. |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | cadena (secreto) | ninguno | Un token Bearer; prevalece sobre Basic. |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | cadena | ninguno | Nombre de usuario Basic, usado cuando no hay token. |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | cadena (secreto) | ninguno | Contraseña Basic. |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | lista de `name=value` | vacío | Cabeceras adicionales, separadas por comas, aplicadas al final (de modo que un `Authorization` personalizado prevalece): el `Api-Key` de New Relic, el `X-Scope-OrgID` de Mimir. |

`GET /mockserver/configuration` enmascara las cabeceras de credenciales de la lista: `Api-Key=NRAK-1234,X-Scope-OrgID=tenant-a`
se lee de vuelta como `Api-Key=***REDACTED***,X-Scope-OrgID=tenant-a`, y reenviar eso conserva la clave real.
[Credenciales al leer la configuración de vuelta](#credenciales-al-leer-la-configuración-de-vuelta) explica cómo
editar una lista así.

### Tiempo límite de inactividad de una respuesta en streaming

Cierra una respuesta ascendente en streaming que no ha enviado nada durante este número de segundos, registrando la
parte capturada como cortada; la respuesta del cliente termina incompleta. Cada fragmento reinicia el reloj, y el tiempo
que se pasa esperando a que un cliente lento tome lo que ya llegó no cuenta; un cliente que deja de leer lo corta, en
cambio, el [tiempo límite de bloqueo de escritura de respuesta](#tiempo-límite-de-bloqueo-de-escritura-de-respuesta). `0` nunca cierra un
stream por inactividad, de modo que un servicio ascendente detenido retiene su conexión para siempre.

- **Tipo** entero (segundos), **valor predeterminado** `60`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.streamIdleTimeoutSeconds`
- **Variable de entorno:** `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS`

### Grabar como completos los streams que cierra el cliente

Un reenvío en streaming que su cliente cierra a medias (una desconexión, o un reinicio de su stream HTTP/2 o HTTP/3) se
graba truncado, sin tiempos de chunks. Con esto activado se graba como completo: conserva `x-mockserver-chunk-delays-ms`
y se marca con `x-mockserver-stream-closed-by-client: true`, de modo que la grabación de un stream que un cliente
decidió abandonar antes se reproduce como uno entero. Solo cuenta un cierre del cliente: un stream que el upstream
interrumpe, y todo cierre que hace el propio servidor (un bloqueo de escritura de la respuesta, una acción de error o
de caos, un error de protocolo o de transporte QUIC, el tramo de un túnel, una parada, un `CLOSE` de punto de
interrupción), se sigue grabando truncado, y decide el primer cierre. Una respuesta del upstream delimitada por el cierre
de la conexión (sin `Content-Length`, no chunked) que el servidor cierra por una razón propia también se graba
truncada, con esta propiedad activada o no. `PUT /mockserver/configuration` la cambia para los streams que empiecen después.

- **Tipo** booleano, **valor por defecto** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.recordClientClosedStreamsComplete`
- **Variable de entorno:** `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE`

### Grabar los streams abiertos al parar

Un reenvío en streaming se graba cuando su stream termina, así que un stream que el upstream nunca termina (un flujo de eventos, por ejemplo) se pierde si
el servidor se para antes. Con esto activado, una parada (`PUT /mockserver/stop`, un `stop()` en proceso, o `SIGINT` o `SIGTERM` de la línea de
comandos) termina primero cada stream grabable que sigue abierto: el cliente ve el final normal del stream, y el reenvío se graba como completo, con su
`x-mockserver-chunk-delays-ms` y la cabecera `x-mockserver-stream-closed-by-mockserver-stop: true`. Después la parada espera a que la grabación llegue a
`persistedRecordedExpectationsPath`. Todos los caminos de una parada comparten una sola espera de 5 segundos: una llamada posterior sigue terminando los
streams abiertos desde entonces, pero espera solo lo que queda, y un stream no grabado a tiempo se avisa una vez con un `WARN`.
[`maxStreamingCaptureBytes`](#captura-máxima-del-cuerpo-de-una-respuesta-en-streaming) sigue limitando lo que se conserva. Activarlo también hace que una señal pare el servidor como
`PUT /mockserver/stop` ([Parada](operations.md#parada)). `PUT /mockserver/configuration` lo cambia para los streams que empiecen después.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.recordOpenStreamsOnStop`
- **Variable de entorno:** `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP`

### Grabar el tiempo de los streams truncados

Un reenvío en streaming grabado como truncado (el upstream lo cierra o lo reinicia sin terminarlo, queda inactivo más de
[`streamIdleTimeoutSeconds`](#tiempo-límite-de-inactividad-de-una-respuesta-en-streaming), su llamada al upstream falla o supera
[`maxStreamingCaptureBytes`](#captura-máxima-del-cuerpo-de-una-respuesta-en-streaming)) se graba sin el tiempo de los chunks. Con esto
activado conserva `x-mockserver-chunk-delays-ms` para los chunks capturados antes del corte y sigue marcado con
`x-mockserver-stream-truncated: true`; nada se cronometra después del corte, así que la memoria sigue acotada. Entonces `record_llm_fixtures`
convierte una grabación `text/event-stream` truncada con ese tiempo en una respuesta SSE que reproduce los eventos capturados antes del corte
con sus retrasos grabados, omite un evento que el corte dejó a medias, añade una cabecera `x-mockserver-fixture-warning` y termina el
stream con normalidad. Una grabación truncada de cualquier otro tipo de contenido, y toda grabación con esto desactivado, sigue
convirtiéndose en una sola respuesta estática. Un stream que cierra el cliente se trata en
[Grabar como completos los streams que cierra el cliente](#grabar-como-completos-los-streams-que-cierra-el-cliente).
`PUT /mockserver/configuration` lo cambia para los streams que empiecen después.

- **Tipo** booleano, **valor por defecto** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.recordTruncatedStreamTiming`
- **Variable de entorno:** `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING`

### Retraso global de respuesta

Añade este número de milisegundos a cada respuesta que envía una expectativa, además del retraso propio de la
expectativa: 200 aquí y 100 en la expectativa hacen 300. Una forma rápida de dar algo de latencia a todos los endpoints
simulados.

- **Tipo** entero (milisegundos), **valor predeterminado** vacío: sin retraso
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.globalResponseDelayMillis`
- **Variable de entorno:** `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS`

### Drenado de conexiones en el apagado ordenado

Al detenerse (`PUT /mockserver/stop`, `ClientAndServer.stop()`), el servidor deja de aceptar conexiones y espera hasta
este número de milisegundos a que terminen las peticiones en curso; al llegar al plazo registra un `WARN` con cuántas
quedaban y se detiene de todos modos. Una respuesta en streaming está en curso hasta su último evento; una conexión
keep-alive, un WebSocket o un túnel `CONNECT` no retienen la parada. `0` se detiene de inmediato.

- **Tipo** entero (milisegundos), **valor predeterminado** `15000` (15 segundos)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.stopDrainMillis`
- **Variable de entorno:** `MOCKSERVER_STOP_DRAIN_MILLIS`

## Configuración de liveness

### Ruta para las sondas HTTP GET de liveness / healthcheck

Una ruta que responde a `GET` con el estado del servidor (`200`, su versión y los puertos enlazados), como hace
`PUT /mockserver/status`, para sondas que solo pueden enviar un `GET`. Se responde antes que cualquier expectativa o
proxy. Vacía, responde solo `PUT /mockserver/status`.

- **Tipo** cadena (ruta), **valor predeterminado** vacío: ninguna
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.livenessHttpGetPath`
- **Variable de entorno:** `MOCKSERVER_LIVENESS_HTTP_GET_PATH`

```bash
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/configuration -d '{"livenessHttpGetPath": "/health"}'
curl -s http://localhost:1080/health
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.1"
}
```

## Configuración de multitenencia (espacios de nombres)

### Cabecera de petición que limita la coincidencia a un espacio de nombres (tenant)

Permite que varios equipos o suites compartan un servidor sin que sus expectativas colisionen. Una expectativa puede
tener un `namespace`; una petición elige su espacio de nombres con esta cabecera, y entonces coincide con las
expectativas de ese espacio de nombres y con las globales (sin espacio de nombres), nunca con las de otro. Una petición
sin la cabecera coincide solo con las expectativas globales. Sin expectativas con espacio de nombres, nada cambia.

- **Tipo** cadena (nombre de cabecera), **valor predeterminado** `X-MockServer-Namespace`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.matchNamespaceHeader`
- **Variable de entorno:** `MOCKSERVER_MATCH_NAMESPACE_HEADER`

`PUT /mockserver/clear?type=expectations&namespace=T` borra solo el espacio de nombres `T`, y
`PUT /mockserver/retrieve?type=active_expectations&namespace=T` devuelve las expectativas de `T` y las globales; ambos
aceptan también el espacio de nombres como cabecera. [Ejecutar pruebas en paralelo](running-tests-in-parallel.md) lo usa.

## Configuración de OpenAPI

Cómo se comportan las expectativas creadas a partir de especificaciones OpenAPI, y el proxy de validación.
[OpenAPI](openapi.md) las trata.

### Prefijo de la ruta de contexto de OpenAPI

Un prefijo que se añade a cada ruta tomada de una especificación: con `/api/v1`, el `/items` de la especificación se
compara en `/api/v1/items`.

- **Tipo** cadena (ruta), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.openAPIContextPathPrefix`
- **Variable de entorno:** `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX`

### Validación de respuestas OpenAPI

Comprueba cada respuesta de una expectativa creada a partir de una especificación contra el esquema del que salió, y
registra toda infracción como `OPENAPI_RESPONSE_VALIDATION_FAILED`. La respuesta se envía en ambos casos.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.openAPIResponseValidation`
- **Variable de entorno:** `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION`

### Forzar la validación de respuestas de los mocks

Con [`openAPIResponseValidation`](#validación-de-respuestas-openapi) activado, sustituye una respuesta que falla la
validación por un `502` y la lista de infracciones, como hace [`validateProxyEnforce`](#forzar-el-proxy-de-validación) con el
tráfico con proxy.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.enforceResponseValidationForMocks`
- **Variable de entorno:** `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS`

### Validar las peticiones contra la especificación OpenAPI

Comprueba una petición con la que coincide una expectativa creada a partir de una especificación contra esa
especificación antes de responder: una que la incumple (un cuerpo ausente o mal formado) recibe `400` con las
infracciones y se registra como `OPENAPI_REQUEST_VALIDATION_FAILED`. Las expectativas con su propio comparador de
petición no se ven afectadas.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.validateRequestsAgainstOpenApiSpec`
- **Variable de entorno:** `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC`

### Especificación OpenAPI del proxy de validación

Una especificación (URL, ruta de archivo, o el propio JSON o YAML) contra la que se comprueba toda petición reenviada o
con proxy, y su respuesta ascendente. Las infracciones se registran como `OPENAPI_REQUEST_VALIDATION_FAILED` y
`OPENAPI_RESPONSE_VALIDATION_FAILED`; el tráfico pasa salvo que [`validateProxyEnforce`](#forzar-el-proxy-de-validación) esté
activado. `--validate-openapi <spec>` en la línea de comandos lo fija.

- **Tipo** cadena, **valor predeterminado** vacío: desactivado
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.validateProxyOpenAPISpec`
- **Variable de entorno:** `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC`

### Forzar el proxy de validación

Con una [especificación de validación](#especificación-openapi-del-proxy-de-validación) fijada, rechaza con `400` una petición reenviada
que la incumple y sustituye por `502` una respuesta ascendente que la incumple. Una respuesta en streaming ya va de
camino cuando se comprueba, así que solo se informa. `--validate-enforce` en la línea de comandos lo fija.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.validateProxyEnforce`
- **Variable de entorno:** `MOCKSERVER_VALIDATE_PROXY_ENFORCE`

### Generar valores de ejemplo realistas

Rellena un esquema sin `example` con valores verosímiles para su formato (direcciones de correo, fechas, UUID) en lugar
de marcadores fijos. Los valores son deterministas: la misma semilla da la misma salida.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.generateRealisticExampleValues`
- **Variable de entorno:** `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES`

## Configuración de mensajería asíncrona

Valores predeterminados para la simulación de brokers AsyncAPI ([AsyncAPI](asyncapi.md)). Un `brokerConfig` en el cuerpo
de `PUT /mockserver/asyncapi` los sobrescribe para esa petición.

### Servidores bootstrap de Kafka predeterminados

Los brokers de Kafka que se usan cuando una petición no da `brokerConfig.kafkaBootstrapServers`. Vacío, cada petición
debe nombrar sus brokers. Son los únicos brokers que puede usar una petición SASL (`securityProtocol` `SASL_PLAINTEXT` o
`SASL_SSL`), porque el servidor guarda su inicio de sesión, así que una petición SASL necesita que esto esté fijado. Se
fija al arrancar; un `PUT` lo ignora con una advertencia.

- **Tipo** cadena (`host:port`, separados por comas), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.asyncKafkaBootstrapServers`
- **Variable de entorno:** `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS`

### URL predeterminada del broker MQTT

El broker MQTT que se usa cuando una petición no da `brokerConfig.mqttBrokerUrl`, como `tcp://localhost:1883`.

- **Tipo** cadena (URL), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.asyncMqttBrokerUrl`
- **Variable de entorno:** `MOCKSERVER_ASYNC_MQTT_BROKER_URL`

### URI AMQP (RabbitMQ) predeterminado

El broker AMQP que se usa cuando una petición no da `brokerConfig.amqpUri`, como `amqp://guest:guest@localhost:5672/`.
El exchange y la routing key de cada canal salen de su `bindings.amqp`.

- **Tipo** cadena (URI), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.asyncAmqpUri`
- **Variable de entorno:** `MOCKSERVER_ASYNC_AMQP_URI`

### Configuración JAAS de SASL para Kafka

El inicio de sesión SASL de Kafka (una configuración JAAS) que usa el servidor cuando una petición pide `SASL_PLAINTEXT`
o `SASL_SSL`; la petición elige el protocolo y el `saslMechanism`, esto da el nombre de usuario y la contraseña.

- **Tipo** cadena (secreto), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.asyncKafkaSaslJaasConfig`
- **Variable de entorno:** `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG`

El inicio de sesión va solo a los brokers de [`asyncKafkaBootstrapServers`](#servidores-bootstrap-de-kafka-predeterminados): una
petición SASL debe nombrar ninguno o los mismos (en cualquier orden), y una que nombre otros recibe `400` sin que se
envíe nada, de modo que quien llama no pueda recoger la contraseña con un broker propio. Se fija al arrancar:
`PUT /mockserver/asyncapi` rechaza un `saslJaasConfig` con `400`, `PUT /mockserver/configuration` lo ignora con una
advertencia, y nunca se devuelve ni se imprime.

```bash nocheck
MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG='org.apache.kafka.common.security.plain.PlainLoginModule required username="inventory" password="change-me";'
```

### Almacenes TLS de claves y de confianza de Kafka

El almacén de confianza, y el almacén de claves para TLS mutuo, que usa el cliente de Kafka cuando una petición pide el
`securityProtocol` `SSL` o `SASL_SSL`. Cada uno de los cinco es una propiedad del sistema, una clave del archivo de
propiedades y una variable de entorno:

- `mockserver.asyncKafkaSslTruststoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` (una ruta de archivo)
- `mockserver.asyncKafkaSslTruststorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` (una contraseña; secreto)
- `mockserver.asyncKafkaSslKeystoreLocation` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` (una ruta de archivo)
- `mockserver.asyncKafkaSslKeystorePassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` (una contraseña; secreto)
- `mockserver.asyncKafkaSslKeyPassword` / `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` (una contraseña; secreto)

Se fijan al arrancar. `PUT /mockserver/asyncapi` rechaza un campo `ssl*` de `kafkaSecurity` (con cualquier grafía, y las
mismas claves directamente en `brokerConfig`) con `400`, nombrando la propiedad y la variable de entorno que lo
sustituyen y sin repetir el valor; `PUT /mockserver/configuration` ignora los cinco con una advertencia, una contraseña
sea cual sea su valor. Las contraseñas nunca se devuelven, imprimen ni registran; `GET /mockserver/configuration`
muestra las dos rutas. Mientras haya alguno fijado, una petición `SSL` queda ligada a
[`asyncKafkaBootstrapServers`](#servidores-bootstrap-de-kafka-predeterminados) como una petición SASL, de modo que el
certificado va solo a los brokers que elegiste.

### Almacenes TLS de claves y de confianza de MQTT

El almacén de claves y el almacén de confianza que usa el cliente MQTT para un broker `ssl://` o `wss://` (cualquier
esquema salvo `tcp://` y `ws://`), con sus contraseñas y tipos (`PKCS12` o `JKS`). Cada uno de los seis es una propiedad
del sistema, una clave del archivo de propiedades y una variable de entorno:

- `mockserver.asyncMqttSslKeystoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` (una ruta de archivo)
- `mockserver.asyncMqttSslKeystorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` (una contraseña; secreto)
- `mockserver.asyncMqttSslKeystoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` (un tipo de almacén)
- `mockserver.asyncMqttSslTruststoreLocation` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` (una ruta de archivo)
- `mockserver.asyncMqttSslTruststorePassword` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` (una contraseña; secreto)
- `mockserver.asyncMqttSslTruststoreType` / `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` (un tipo de almacén)

Se fijan al arrancar. `PUT /mockserver/asyncapi` rechaza con `400` cada clave de `mqttSecurity.sslProperties`, sin
repetir el valor; `PUT /mockserver/configuration` ignora los seis con una advertencia, una contraseña sea cual sea su
valor. Las contraseñas nunca se devuelven, imprimen ni registran; `GET /mockserver/configuration` muestra los otros
cuatro. Mientras haya alguno fijado, el `mqttBrokerUrl` de una petición que no sea `tcp://` ni `ws://` debe omitirse o ser
igual (sin distinguir mayúsculas ASCII) a [`asyncMqttBrokerUrl`](#url-predeterminada-del-broker-mqtt), al que el cliente se
conecta entonces; el propio `asyncMqttBrokerUrl` queda fijado al arrancar.

### Máximo de mensajes registrados por canal

El mayor número de mensajes que conserva un suscriptor por canal; superado, salen primero los más antiguos, de modo que
un topic muy activo no pueda llenar la memoria.

- **Tipo** entero, **valor predeterminado** `1000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.asyncRecordedMessageMaxEntries`
- **Variable de entorno:** `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES`

## Configuración de MCP (model context protocol)

### Activar el endpoint MCP

Sirve MCP (el Model Context Protocol, sobre su transporte HTTP streamable, JSON-RPC 2.0) en `/mockserver/mcp`, de modo
que los asistentes de IA puedan crear expectativas, verificar peticiones, leer el tráfico y depurar discrepancias
([Configuración de MCP](mcp-setup.md)). Está bajo la misma autenticación del plano de control que la API REST.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.mcpEnabled`
- **Variable de entorno:** `MOCKSERVER_MCP_ENABLED`

## Configuración de WASM

### Activar la coincidencia de cuerpos con WASM

Permite subir módulos WebAssembly como comparadores de cuerpo personalizados, ejecutados en sandbox respecto al host
([Reglas WASM](wasm-rules.md)).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.wasmEnabled`
- **Variable de entorno:** `MOCKSERVER_WASM_ENABLED`

### Páginas máximas de memoria de WASM

El mayor número de páginas de 64 KiB de memoria lineal que puede usar un módulo: 256 páginas son 16 MiB. Súbelo para
módulos que trabajan con cuerpos grandes.

- **Tipo** entero (páginas), **valor predeterminado** `256`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.wasmMaxMemoryPages`
- **Variable de entorno:** `MOCKSERVER_WASM_MAX_MEMORY_PAGES`

### Tiempo límite de ejecución de WASM

El mayor tiempo que puede ejecutarse una llamada a un módulo, en milisegundos. Los módulos se ejecutan mientras se
compara una petición, así que un bucle infinito retendría ese hilo; un módulo que supera el límite se detiene y cuenta
como no coincidente. `0` quita el límite.

- **Tipo** entero (milisegundos), **valor predeterminado** `5000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.wasmExecutionTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`

## Configuración de extensiones

Las extensiones son clases que el servidor carga al arrancar para añadir comportamiento ([Extensiones](extensions.md)).
Este servidor las toma de los [plugins de callback](../../../callback-plugins.md), que todavía no aportan extensiones: una
extensión nombrada en `extensions` detiene el arranque con el mensaje de una clase que no está en el class path, y un
jar en `/extensions` se nombra en stderr y se ignora. Los límites de abajo se aceptan para las extensiones por venir.
Todos se fijan antes del arranque; `PUT /mockserver/configuration` los ignora con una advertencia, de modo que el plano
de control nunca pueda cargar código. Un límite fijado por debajo de `1` cuenta como `1`, salvo
`extensionListenerMaxBytes`.

### Extensiones

Extensiones que cargar e iniciar. Cada una debe implementar `org.mockserver.extension.Extension` con un constructor
público sin argumentos; una que no se puede cargar o iniciar detiene el arranque. `--extensions` en la línea de comandos
lo fija.

- **Tipo** lista de nombres de clase, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensions`
- **Variable de entorno:** `MOCKSERVER_EXTENSIONS`

### Búsqueda de extensiones

Carga además toda extensión listada en un archivo `META-INF/services/org.mockserver.extension.Extension` del class path,
registrando de dónde vino cada una. Solo cuando controles todo lo que hay en él.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionScanning`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_SCANNING`

### Tiempo límite de inicio de las extensiones

Cuánto pueden tardar el `start`, el `onStarted` y el `stop` de cada extensión; un `start` o un `onStarted` lentos detienen
el arranque.

- **Tipo** entero (milisegundos), **valor predeterminado** `30000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionStartTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS`

### Límite de rutas de administración de las extensiones

El mayor número de llamadas a [rutas de administración](extensions.md) (bajo
`/mockserver/extensions/<name>/`) a la vez; las demás reciben `503` con `Retry-After: 1`, registrado como máximo cada 10
segundos y contado como `mock_server_overload_rejections{reason="extension_admin"}`. Una llamada conserva su lugar hasta
que su código vuelve, incluso pasado su tiempo límite.

- **Tipo** entero, **valor predeterminado** `32`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionAdminMaxInFlight`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT`

### Tiempo límite de las rutas de administración de las extensiones

Cuánto puede tardar una ruta de administración; superado, el servidor responde `500`, interrumpe el código y descarta lo
que devuelva más tarde.

- **Tipo** entero (milisegundos), **valor predeterminado** `30000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionAdminTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS`

### Tamaño de la cola de listeners de las extensiones

Eventos que puede tener en espera un listener; cada listener tiene su propio hilo. Superado, se descartan los eventos
para él, contados en `mock_server_extension_listener_dropped_total`, con una advertencia.

- **Tipo** entero, **valor predeterminado** `10000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionListenerQueueSize`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE`

### Bytes máximos de los listeners de las extensiones

La mayor cantidad de datos de eventos en espera que pueden retener las extensiones `ServeEventListener` y
`ExpectationLifecycleListener`, repartida a partes iguales entre ellas, de modo que una que deja de leer llene solo su
parte; lo que no cabe se descarta y se cuenta. Los cuerpos ya están recortados a `maxLoggedBodyBytes` cuando está
fijado. Los valores inferiores a `1` significan el valor predeterminado.

- **Tipo** entero (bytes), **valor predeterminado** según la memoria: alrededor del 5 % del heap supuesto; 16 MB sin límite
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionListenerMaxBytes`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES`

### Tiempo límite de los ayudantes de las extensiones

El tiempo total que puede dedicar una plantilla a los [ayudantes de extensiones](extensions.md); una
llamada que sigue ejecutándose cuando se agota se interrumpe y la plantilla falla.

- **Tipo** entero (milisegundos), **valor predeterminado** `1000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionHelperTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS`

### Máximo de ayudantes de extensiones en vuelo

Llamadas a ayudantes a la vez; una que lo supera hace fallar su plantilla de inmediato en lugar de esperar.

- **Tipo** entero, **valor predeterminado** `32`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionHelperMaxInFlight`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT`

### Tiempo límite de los filtros de petición y transformadores de respuesta de las extensiones

El tiempo que pueden tardar juntos todos los [filtros de petición](extensions.md)
de una petición, y de nuevo los transformadores de respuesta. Uno que sigue ejecutándose se interrumpe y la petición
recibe `500`, salvo que él y toda extensión posterior fallen abiertos. El `grpc-timeout` de una llamada gRPC incluye este
tiempo. Mantén el doble del valor muy por debajo de `inboundConnectionIdleTimeoutMillis` y `stopDrainMillis`; el
servidor avisa al arrancar cuando no es así.

- **Tipo** entero (milisegundos), **valor predeterminado** `1000`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionDataPlaneTimeoutMillis`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS`

### Máximo en vuelo de los filtros de petición y transformadores de respuesta de las extensiones

Ejecuciones de filtros y transformadores a la vez, compartidas; superado, una petición recibe `503` con `Retry-After: 1`
(o se los salta, cuando todos los implicados fallan abiertos), contado como
`mock_server_overload_rejections{reason="extension_dataplane"}`.

- **Tipo** entero, **valor predeterminado** `32`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.extensionDataPlaneMaxInFlight`
- **Variable de entorno:** `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT`



## Configuración de gRPC

[gRPC](grpc.md) trata la simulación de servicios gRPC.

### Activar la compatibilidad con gRPC

Recibe peticiones gRPC sobre HTTP/2, convierte su protobuf en JSON y las compara con las expectativas, una vez cargados
los descriptores (desde los dos directorios de abajo o con `PUT /mockserver/grpc/descriptors`); sin descriptores no se
intercepta nada.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.grpcEnabled`
- **Variable de entorno:** `MOCKSERVER_GRPC_ENABLED`

### Directorio de descriptores gRPC

Un directorio de conjuntos de descriptores compilados (`.dsc` o `.desc`), todos cargados al arrancar. Crea uno con
`protoc --descriptor_set_out=inventory.dsc --include_imports inventory.proto`.

- **Tipo** cadena (directorio), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.grpcDescriptorDirectory`
- **Variable de entorno:** `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY`

### Directorio de fuentes proto de gRPC

Un directorio de archivos `.proto` compilados con `protoc` al arrancar.

- **Tipo** cadena (directorio), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.grpcProtoDirectory`
- **Variable de entorno:** `MOCKSERVER_GRPC_PROTO_DIRECTORY`

### Ruta de protoc de gRPC

El `protoc` que se ejecuta para [`grpcProtoDirectory`](#directorio-de-fuentes-proto-de-grpc); el predeterminado lo busca en
`PATH`. Se fija antes del arranque: un `PUT` no puede elegir qué programa ejecuta el servidor.

- **Tipo** cadena (ruta), **valor predeterminado** `protoc`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.grpcProtocPath`
- **Variable de entorno:** `MOCKSERVER_GRPC_PROTOC_PATH`

## Configuración de DNS

[DNS](dns.md) trata la simulación de respuestas DNS.

### Activar la simulación de DNS

Arranca un servidor DNS UDP que responde a las consultas a partir de expectativas DNS (tipos de registro `A`, `AAAA`,
`CNAME`, `MX`, `SRV`, `TXT` y `PTR`). Si su [puerto](#puerto-dns) no se puede abrir, el servidor no arranca en absoluto, en
lugar de ejecutarse sin DNS.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dnsEnabled`
- **Variable de entorno:** `MOCKSERVER_DNS_ENABLED`

### Puerto DNS

El puerto UDP del servidor DNS. `0` elige uno libre, saltándose los puertos que retiene otro programa, de modo que las
consultas a él en `127.0.0.1` lleguen a este servidor. Escucha en
[`localBoundIP`](#ip-local-de-enlace-para-aceptar-conexiones-de-socket), o en todas las direcciones cuando está vacío. Se usa
solo con [`dnsEnabled`](#activar-la-simulación-de-dns).

- **Tipo** entero, **valor predeterminado** `0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dnsPort`
- **Variable de entorno:** `MOCKSERVER_DNS_PORT`

El puerto en uso está en el campo `dnsPort` de `PUT /mockserver/status` (`{"ports":[1080],"dnsPort":53053,...}`, ausente
mientras DNS está desactivado), y en la línea de arranque `DNS mock server started on port: ...`. Con el [lanzador
Java](../../../java-launcher.md), `ClientAndServer.getDnsPort()` lanza `UnsupportedOperationException`: lee el estado en su
lugar.

Cuando el puerto no se puede abrir, el servidor cierra los puertos que había abierto, imprime una línea y sale con un
estado distinto de cero, de modo que un contenedor se detiene (y en Kubernetes muestra `CrashLoopBackOff`) en lugar de
ejecutarse sin DNS:

```text
DNS mocking is enabled (dnsEnabled=true, dnsPort=5353) but UDP port 5353 could not be opened or bound, so MockServer cannot start: free the port if another application holds it, choose a different dnsPort (0 picks a free port, and a port below 1024 can need extra privileges), or set dnsEnabled=false to run without DNS mocking (underlying error: NativeIoException: bind(..) failed with error(-98): Address already in use)
```

El texto tras `underlying error:` varía según la plataforma; busca `Address already in use` o `Permission denied`.

- **Otro programa retiene el puerto.** En el `53` suele ser el resolvedor del host (`systemd-resolved`, `dnsmasq`); el
  `5353` es mDNS, ocupado en macOS y en Linux con Avahi. En macOS eso incluye un programa que escucha solo en IPv4, ya
  que las consultas a `127.0.0.1` llegarían a él; el error nombra entonces el conflicto y da un comando `lsof` para
  encontrarlo.
- **Otro servidor tiene el mismo `dnsPort`**, como forks de pruebas en paralelo que comparten un archivo de propiedades:
  todos menos el primero fallan al arrancar. Da a cada uno su propio puerto, o `0`.
- **El puerto necesita privilegios** (`Permission denied`): en Linux un puerto por debajo de 1024 necesita root salvo que
  `net.ipv4.ip_unprivileged_port_start` lo permita. La imagen se ejecuta como un usuario sin privilegios, así que esto
  ocurre con `--network host` o dondequiera que ese ajuste valga 1024 (Docker lo fija en 0 dentro de un contenedor, de
  modo que el `53` suele funcionar allí). El mensaje lista las soluciones: un puerto desde 1024 publicado como el que
  quieres (`-p 53:5053/udp` con `dnsPort=5053`), ejecutar como root (`--user 0`), o
  `--sysctl net.ipv4.ip_unprivileged_port_start=53`. `--cap-add NET_BIND_SERVICE` no ayuda a un usuario sin privilegios.

Un `dnsPort` que no es un número de puerto (por encima de 65535) falla del mismo modo, con `its server could not start
on UDP port ...` en la línea.

### Tamaño de las respuestas DNS y límites de registros

El servidor DNS habla solo UDP. Una respuesta mayor que el límite UDP del cliente (512 bytes, o el tamaño mayor que
anuncia un cliente EDNS(0), normalmente 4096) se envía con tantos registros enteros como caben y la bandera `TC`
(truncado); un resolvedor reintenta entonces por TCP, que no se sirve. Para devolver muchos registros, mantente por
debajo del límite o usa un cliente EDNS(0).

- Un valor `TXT` de más de 255 bytes se divide en varias cadenas, como exige la RFC 1035; los resolvedores las unen, de
  modo que una clave DKIM larga llega entera.
- Un registro que no se puede codificar (una dirección IP que no se analiza, un valor IPv6 en un registro `A`, una
  etiqueta de más de 63 bytes, un nombre de más de 255 bytes) hace que la respuesta sea `SERVFAIL`, con el motivo
  registrado, en lugar de una respuesta verosímil pero equivocada.

## Configuración de service mesh / sidecar

Ejecutar el servidor como sidecar de Kubernetes que intercepta el tráfico de forma transparente. [Proxy
transparente](transparent-proxy.md) tiene las configuraciones.

### Proxy transparente activado

Trata cada conexión como una petición de proxy cuyo destino es su cabecera `Host`, de modo que la intercepción con
`REDIRECT` de iptables funciona sin que los clientes envíen `CONNECT` ni sepan que hay un proxy. Una petición con la que
coincide una expectativa la responde esta; cualquier otra se reenvía a su destino original.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.transparentProxyEnabled`
- **Variable de entorno:** `MOCKSERVER_TRANSPARENT_PROXY_ENABLED`

En Linux, el destino original de una conexión con `REDIRECT` (`SO_ORIGINAL_DST`) se lee de la tabla de seguimiento de
conexiones.

### Modo TPROXY del proxy transparente

Encuentra el destino original con TPROXY de Linux en lugar de `REDIRECT`: es la dirección local del socket, que conserva
el destino TPROXY, de modo que el servidor reenvía a la dirección real en lugar de fiarse de `Host`. Necesita Linux,
`CAP_NET_ADMIN` y reglas de iptables TPROXY.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.transparentProxyTproxy`
- **Variable de entorno:** `MOCKSERVER_TRANSPARENT_PROXY_TPROXY`

### Resolución del destino original del proxy transparente mediante eBPF

Encuentra el destino original en un mapa hash eBPF fijado, con clave de cookie de socket, que rellena un programa
externo `cgroup/connect4`: otra forma de recuperarlo distinta de TPROXY. Necesita Linux, `CAP_BPF`, un kernel con BTF y
ese programa.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.transparentProxyEbpf`
- **Variable de entorno:** `MOCKSERVER_TRANSPARENT_PROXY_EBPF`

### Ruta del mapa eBPF del proxy transparente

El mapa fijado para la [resolución con eBPF](#resolución-del-destino-original-del-proxy-transparente-mediante-ebpf): un mapa hash BPF
con una clave `u64` (la cookie de socket) y un valor de 6 bytes (dirección IPv4 y puerto, en orden de bytes de red).

- **Tipo** cadena (ruta), **valor predeterminado** `/sys/fs/bpf/mockserver_orig_dst`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.transparentProxyEbpfMapPath`
- **Variable de entorno:** `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH`

### Orígenes de confianza del protocolo PROXY

Los orígenes de conexión de los que se acepta una [cabecera del protocolo PROXY](transparent-proxy.md) cuando
`transparentProxyEnabled` está activado: direcciones IPv4 e IPv6 y bloques CIDR, separados por comas (`10.0.1.17`,
`10.0.1.0/24`, `fd00:1::/64`). Una conexión de cualquier otro origen que empiece con una cabecera del protocolo PROXY,
versión 1 o 2, se cierra en cuanto se lee la firma; la cabecera ni se aplica ni se pasa. Una conexión que no envía
cabecera no se ve afectada, ni tampoco el tramo de loopback de un túnel. Indica el balanceador de carga que añade la
cabecera, nunca un rango desde el que se conectan los clientes.

El origen es el par TCP de la conexión, que tras un balanceador que conserva las direcciones de los clientes es el
cliente, no el balanceador. Un par IPv6 mapeado desde IPv4 se compara como la dirección IPv4 que contiene. Una entrada
se rechaza, y con ella el arranque, antes de enlazar ningún puerto, cuando es un nombre de host, está negada, tiene bits
activados después de su prefijo (`10.1.2.3/8`), es `/0`, cubre todas las direcciones IPv4 (un bloque IPv6 que contiene
`::ffff:0:0/96`), tiene un ID de zona, tiene una parte IPv4 con un cero a la izquierda, se escribe `::a.b.c.d`, o
cuando el valor no está en blanco y no contiene ninguna entrada. La comprobación se hace aunque `transparentProxyEnabled`
esté desactivado, porque una actualización de la configuración puede activarlo. Las entradas en vigor se registran al
arrancar.

Un rechazo se registra como advertencia como máximo una vez por minuto, con el número de rechazos desde la última
advertencia, y en el nivel `DEBUG` entre una y otra, de modo que un cliente que siga enviando cabeceras no pueda llenar
el registro de eventos.

Se fija al arrancar: una actualización de la configuración que aporte otro valor se ignora y se registra una
advertencia.

- **Tipo** cadena (direcciones IP y bloques CIDR separados por comas), **valor por defecto** vacío, que acepta una
  cabecera de cualquier origen
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proxyProtocolTrustedSources`
- **Variable de entorno:** `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES`

## Configuración de clúster

Varios servidores que comparten un estado: las expectativas y el estado de los escenarios se replican entre los
servidores que comparten un nombre de clúster, sobre un transporte compatible con JGroups integrado en el binario. Cada
servidor sigue registrando solo las peticiones que recibió; el [fan-in](#fan-in-de-verificación-del-clúster) las reúne para la
verificación. [Persistir expectativas](persisting-expectations.md) muestra un clúster.

```mermaid
flowchart LR
    accTitle: Tres servidores en clúster tras un balanceador de carga comparten expectativas y reúnen las peticiones grabadas para la verificación
    LB["Balanceador de carga"] --> A["mock-server A"]
    LB --> B["mock-server B"]
    LB --> C["mock-server C"]
    A <-- "expectativas (JGroups)" --> B
    B <-- "expectativas (JGroups)" --> C
    T["Prueba: PUT /mockserver/verify"] --> A
    A -. "clusterVerifyFanIn: peticiones grabadas" .-> B
    A -. "clusterVerifyFanIn: peticiones grabadas" .-> C
```

### Backend de estado

Dónde viven las expectativas y el registro de peticiones: `memory`, cada servidor por su cuenta, o `infinispan`,
replicado en un clúster. Ambos forman parte del binario; no hay que añadir nada.

- **Tipo** `memory` o `infinispan`, **valor predeterminado** `memory`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.stateBackend`
- **Variable de entorno:** `MOCKSERVER_STATE_BACKEND`

### Clúster activado

Se une a un clúster por la red. Desactivado, un servidor se ejecuta solo, sin transporte.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterEnabled`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_ENABLED`

### Nombre del clúster

Los servidores con el mismo nombre forman un clúster. Cámbialo para mantener separados clústeres distintos en una misma
red.

- **Tipo** cadena, **valor predeterminado** `mockserver-cluster`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterName`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_NAME`

### Configuración de transporte del clúster

Un archivo XML de JGroups que describe el transporte. Vacío usa una pila `SHARED_LOOPBACK` integrada, para un solo
proceso (sin red). Para hosts en una red, da un archivo con un transporte real y un protocolo de descubrimiento. Los
protocolos que ejecuta el servidor son `TCP`, `SHARED_LOOPBACK`, `TCPPING`, `dns.DNS_PING`, `SHARED_LOOPBACK_PING`,
`MERGE3`, `FD_ALL3`, `VERIFY_SUSPECT2`, `NAKACK2`, `UNICAST3`, `STABLE`, `GMS`, `UFC`, `MFC` y `FRAG2`; un archivo que
nombra otro detiene el arranque con `unsupported protocol ...` antes de enlazar nada.

- **Tipo** cadena (ruta), **valor predeterminado** vacío: la pila `SHARED_LOOPBACK` integrada
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterTransportConfig`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG`

### Tiempos compartidos del clúster activados

Cómo cuenta sus usos en un clúster una expectativa de uso limitado (`Times.exactly(n)`). Activado, el recuento se
comparte mediante un compare-and-set en el almacén replicado, de modo que responde exactamente *n* veces en todo el
clúster, a costa de una escritura replicada síncrona cada vez que coincide. Desactivado, cada servidor cuenta por su
cuenta, más rápido, y el clúster puede responder hasta *n* veces por servidor.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterSharedTimesEnabled`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED`

### Fan-in de verificación del clúster

Cada servidor guarda su propio registro de las peticiones que recibió, así que detrás de un balanceador de carga una
verificación ve solo el tráfico que llegó al servidor al que preguntó, y puede pasar o fallar con una parte del cuadro.
Con el fan-in activado, un servidor pide a cada par de [`clusterVerifyFanInPeers`](#pares-del-fan-in-de-verificación-del-clúster) sus
registros, los combina y verifica o recupera sobre todo el clúster; si no se puede llegar a un par, la llamada falla en
lugar de responder con parte de los datos.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterVerifyFanIn`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN`

### Pares del fan-in de verificación del clúster

Las URL base de los demás servidores, separadas por comas (`http://mockserver-1:1080,http://mockserver-2:1080`): todos
los servidores salvo este. Vacío, el fan-in no hace nada. Se fija al arrancar: el fan-in envía el [token de
pares](#token-de-autenticación-de-los-pares-del-fan-in-del-clúster) a cada uno, de modo que quien llama a la API no debe poder añadir un host.

- **Tipo** lista de URL, **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterVerifyFanInPeers`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS`

### Token de autenticación de los pares del fan-in del clúster

El valor de `Authorization` que se envía a los pares durante el fan-in, usado exactamente como se da (es decir, con su
esquema: `Bearer eyJ...`), para un plano de control que exige autenticación. Fíjalo igual en todos los servidores;
déjalo vacío cuando el plano de control está abierto. Trátalo como un secreto compartido y prefiere TLS entre
servidores. `GET /mockserver/configuration` nunca lo devuelve, y se fija al arrancar (un `PUT` se ignora con una
advertencia que no lo muestra).

- **Tipo** cadena (secreto), **valor predeterminado** vacío: no se envía ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.clusterFanInPeerAuthToken`
- **Variable de entorno:** `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN`

## Configuración del almacén de blobs en la nube

Dónde se guardan los blobs (expectativas persistidas, cassettes grabados, archivos de fixtures): el disco local, la
memoria o un almacén de objetos en la nube. Los almacenes S3, GCS y Azure están integrados; un tipo de nube solo
arranca cuando su módulo está listado en [`blobStoreModules`](#módulos-de-almacén-de-blobs-en-la-nube), lo que equivale a que el
módulo esté en un class path. El almacén de Azure firma una SAS de cuenta a partir de la clave de la cadena de conexión.

### Tipo de almacén de blobs

`filesystem` escribe en el disco local; `memory` guarda los blobs en el proceso, y se pierden cuando este termina; `s3`,
`gcs` y `azure` usan ese almacén de objetos, configurado abajo.

- **Tipo** `filesystem`, `memory`, `s3`, `gcs` o `azure`, **valor predeterminado** `filesystem`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.blobStoreType`
- **Variable de entorno:** `MOCKSERVER_BLOB_STORE_TYPE`

| Propiedad | Variable de entorno | Tipo | Valor predeterminado | Qué hace |
| --- | --- | --- | --- | --- |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | cadena | vacío | El bucket de S3 o GCS; obligatorio para ellos. |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | cadena | vacío: `us-east-1` | La región de S3. |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | cadena (URL) | vacío: el propio de la nube | Otro endpoint: un almacén compatible con S3 (MinIO, LocalStack) o un emulador de GCS (fake-gcs-server), como `http://localhost:9000`. |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | cadena | vacío | Un prefijo para cada clave, para compartir un bucket. El prefijo y la clave se unen con exactamente una `/`, de modo que `mockserver`, `mockserver/` y `/mockserver/` dan todos `mockserver/persistedExpectations.json`; se eliminan una `/` inicial y las `//` dobles, ya que los almacenes compatibles con S3 rechazan `//`. |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | cadena | vacío | El contenedor de Azure; obligatorio para Azure. |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | cadena (secreto) | vacío | La cadena de conexión de Azure, con nombre de cuenta, clave y endpoint; obligatoria para Azure. |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | cadena (secreto) | vacío: la cadena de credenciales predeterminada de AWS | Un id de clave de acceso explícito de S3; vacío usa el entorno, el perfil o el rol de instancia (IRSA). |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | cadena (secreto) | vacío: la cadena de credenciales predeterminada de AWS | La clave secreta que la acompaña. |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | cadena | vacío: a partir de las Application Default Credentials | El proyecto de GCS. |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | entero (segundos) | `10` | Cuánto espera el arranque para volver a leer las expectativas persistidas de un almacén en la nube antes de arrancar sin ellas, con una advertencia; de lo contrario, un endpoint inalcanzable retendría el arranque durante los reintentos del SDK de la nube (unos dos minutos en AWS), haciendo fallar las sondas de disponibilidad. `0` omite la restauración. Solo con `persistExpectations` y un tipo de nube (el almacén `filesystem` recarga mediante `initializationJsonPath`). Se lee una sola vez al arrancar. |

## Configuración de autenticación del plano de control

Quién puede usar el plano de control: crear expectativas, borrar, reiniciar, verificar, recuperar, detener. Cuatro
métodos: mTLS, JWT, [OIDC](#autenticación-oidc-del-plano-de-control) y HTTP Basic. Con varios activados, se comprueba primero
mTLS y deben pasar todos los de mTLS, JWT y OIDC que estén activados; Basic es una alternativa, así que una petición
pasa con credenciales Basic válidas **o** pasando los demás. Todos los ajustes de aquí se fijan al arrancar: un
`PUT /mockserver/configuration` con otro valor se ignora con una advertencia, de modo que quien llama no pueda cambiar
quién puede usar el plano de control. [Autenticación del plano de control](control-plane-auth.md) recorre cada método.

### Autenticación mTLS del plano de control activada

Exige que las peticiones al plano de control lleguen por mTLS, con un certificado de cliente que valide
[`controlPlaneTLSMutualAuthenticationCAChain`](#cadena-de-ca-de-la-autenticación-mtls-del-plano-de-control).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneTLSMutualAuthenticationRequired`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### Cadena de CA de la autenticación mTLS del plano de control

La cadena de CA, un archivo o una ubicación del class path, por la que debe estar firmado un certificado de cliente. Solo
cuenta esta cadena. Sin fijar, se aceptan los certificados firmados por la propia CA del servidor, salvo que esa sea la
CA incluida, cuya clave privada es pública: entonces el servidor se niega a arrancar (y rechaza un cambio que llevaría a
ello) hasta que fijes esta cadena o le des su propia CA con
[`certificateAuthorityCertificate`](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija) y
[`certificateAuthorityPrivateKey`](#clave-privada-de-la-autoridad-certificadora-de-entrada-fija). Una cadena que contiene la CA
incluida también detiene el arranque, ya que cualquiera podría crear un certificado aceptado.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneTLSMutualAuthenticationCAChain`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

En la JVM del cliente Java, la misma propiedad es el único conjunto de CA en el que confía el cliente para el
certificado del servidor, así que debe incluir la CA que lo firmó (la CA del servidor, salvo que el servidor tenga un
certificado propio). Si el cliente y un servidor comparten la propiedad en una misma JVM, da al servidor su propia CA y
pon esa CA en la cadena.

La variable de entorno es `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`, a diferencia del
nombre de la propiedad.

### Clave privada de cliente de la autenticación mTLS del plano de control

La clave privada, un archivo o una ubicación del class path, que presenta el cliente Java para mTLS. Con [el certificado
de abajo](#certificado-de-cliente-de-la-autenticación-mtls-del-plano-de-control) debe ser un par válido, firmado por un certificado de la
[cadena de CA](#cadena-de-ca-de-la-autenticación-mtls-del-plano-de-control), directamente o a través de CA intermedias colocadas tras él
en el archivo de certificados, y no debe ser una CA ni un certificado autofirmado.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlanePrivateKeyPath`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH`

### Certificado de cliente de la autenticación mTLS del plano de control

El certificado, un archivo o una ubicación del class path, que acompaña a esa clave, seguido de las CA intermedias.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneX509CertificatePath`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH`

### Autenticación JWT del plano de control activada

Exige que las peticiones al plano de control lleven un JWT en `Authorization: Bearer <jwt>`, cuya firma verifica una
clave de [`controlPlaneJWTAuthenticationJWKSource`](#origen-jwk-de-la-autenticación-jwt-del-plano-de-control).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneJWTAuthenticationRequired`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED`

### Origen JWK de la autenticación JWT del plano de control

Dónde están las claves que verifican las firmas JWT: una URL, un archivo o una ubicación del class path de un conjunto
JWK.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneJWTAuthenticationJWKSource`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE`

### Audiencia requerida de la autenticación JWT del plano de control

El `aud` que debe llevar un JWT. Vacío, no se comprueba la audiencia, y pasa cualquier token con firma válida; fíjalo
para rechazar tokens emitidos para otros servicios.

- **Tipo** cadena, **valor predeterminado** vacío: no se comprueba
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneJWTAuthenticationExpectedAudience`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE`

### Claims coincidentes de la autenticación JWT del plano de control

Claims que debe llevar un JWT con estos valores, como pares `name=value` separados por comas: `scope=internal,sub=user-123`.

- **Tipo** lista de `name=value`, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneJWTAuthenticationMatchingClaims`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS`

### Claims requeridos de la autenticación JWT del plano de control

Claims que debe llevar un JWT, con cualquier valor, separados por comas: `scope,sub`.

- **Tipo** lista, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneJWTAuthenticationRequiredClaims`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS`

### Autenticación OIDC del plano de control activada

[Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) tiene los seis ajustes. Es segura por
defecto: si una de estas condiciones no se cumple, la comprobación OIDC no arranca y toda petición al plano de control se
rechaza con `401`:

- al menos uno de [`controlPlaneOidcIssuer`](#autenticación-oidc-del-plano-de-control) y `controlPlaneOidcAudience` está
  fijado, o pasaría un token con firma válida emitido para cualquier cosa;
- un `controlPlaneOidcJwksUri` remoto, o un emisor usado para encontrarlo, es `https://`; el `http://` simple se permite
  solo para `localhost` y loopback. También sirve un archivo o una ubicación del class path;
- los tokens llevan `exp`, y se comprueban solo contra algoritmos asimétricos (`RS*`, `PS*`, `ES*`, EdDSA): HMAC y
  `alg=none` se rechazan siempre.

Una petición que falla recibe un simple `Unauthorized for control plane`; el motivo (el emisor, la audiencia o los
ámbitos esperados) va solo al registro del servidor. Deben estar presentes todos los `controlPlaneOidcRequiredScopes`. El
`controlPlaneOidcScopeClaim` `scope` se lee como una cadena separada por espacios; también funcionan claims de arreglo
como `scp`, `roles` o `groups`. Los ámbitos de un principal verificado pueden darle entonces un rol: [Autorización del
plano de control](#autorización-del-plano-de-control).

### Autenticación básica del plano de control activada

Acepta credenciales HTTP Basic, un nombre de usuario y una contraseña, para el plano de control; los usuarios vienen de
[`controlPlaneBasicAuthenticationCredentials`](#credenciales-de-la-autenticación-básica-del-plano-de-control) y de
[`controlPlaneBasicAuthenticationUsersFile`](#archivo-de-usuarios-de-la-autenticación-básica-del-plano-de-control). El nombre de usuario es el
principal en el [registro de auditoría](#registro-de-auditoría-del-plano-de-control).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneBasicAuthenticationRequired`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED`

- Solo por HTTPS: las credenciales enviadas por HTTP simple reciben `401`, ya que cualquiera en el camino podría
  leerlas (y un `401` por HTTP simple nunca pide una contraseña a un navegador).
- Tras 5 contraseñas erróneas desde una dirección, esa dirección espera 1 segundo, luego 2, 4 y así hasta 60, antes de
  que se comprueben nuevas credenciales. Un usuario que ya ha iniciado sesión no queda bloqueado. Los clientes detrás de
  una dirección compartida (un NAT, un balanceador de carga que oculta las direcciones) comparten la espera.
- Sin ningún usuario configurado, o con una entrada que no tiene las formas de abajo, el servidor no arranca.

### Credenciales de la autenticación básica del plano de control

Los usuarios, cada uno `username:passwordHash` o `username:passwordHash:scopes`, separados por `;` o saltos de línea. Se
rechaza una contraseña en texto plano; el hash es uno de:

- **bcrypt** (`$2y$`, `$2b$`, `$2a$`): `htpasswd -nbB -C 12 admin 'my password'` imprime una línea para usar tal cual;
- **argon2** (`$argon2id$`, `$argon2i$`, `$argon2d$`): `echo -n 'my password' | argon2 "$(openssl rand -hex 8)" -id -e`;
- **PBKDF2** (`$pbkdf2-sha256$`, `$pbkdf2-sha512$`): el `pbkdf2_sha256.hash('my password')` de passlib de Python.

- **Tipo** cadena (secreto), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneBasicAuthenticationCredentials`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS`

Los ámbitos, separados por espacios o comas, dan roles al usuario mediante
[`controlPlaneScopeMapping`](#autorización-del-plano-de-control), como hacen los ámbitos OIDC. Los factores de trabajo deben
estar dentro de un coste bcrypt de 4 a 16, de 10 000 a 10 000 000 de iteraciones de PBKDF2, y argon2 como máximo 256 MiB,
16 pasadas y 16 carriles, ya que cada comprobación se ejecuta mientras las peticiones esperan; el servidor avisa al
arrancar de un hash por debajo de la guía actual de OWASP (coste bcrypt 10, PBKDF2-SHA256 600 000 iteraciones, argon2id
19 MiB con 2 pasadas). `htpasswd -B` usa coste 5 salvo que se le dé `-C 12`. El valor se enmascara cuando se imprime la
configuración y `GET /mockserver/configuration` nunca lo devuelve.

```bash nocheck
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED=true \
MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS='admin:$2y$12$Qv0yN...:platform-admins;ci:$2y$12$9fT2a...:qa-team' \
  mock-server run -p 1080
```

### Archivo de usuarios de la autenticación básica del plano de control

Un archivo de usuarios, un `username:passwordHash[:scopes]` por línea con las mismas formas, tal como lo escribe
`htpasswd -B`; se omiten las líneas en blanco y las que empiezan por `#`. Sus usuarios se suman a los de la propiedad de
credenciales. Contiene hashes, así que deja que solo el usuario del servidor lo lea. Se lee al arrancar, y de nuevo
siempre que cambia otro ajuste de autenticación del plano de control.

- **Tipo** cadena (ruta), **valor predeterminado** vacío
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneBasicAuthenticationUsersFile`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE`

### Autenticación básica del plano de control: permitir conexiones inseguras (solo para pruebas)

Acepta credenciales Basic por HTTP simple, donde cualquiera en el camino puede decodificar la contraseña: para pruebas
en una red que no compartes, nunca en otro lugar. Detrás de un proxy que termina TLS, haz que el proxy se conecte al
servidor por HTTPS. El servidor avisa al arrancar cuando está activado.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.controlPlaneBasicAuthenticationAllowInsecure`
- **Variable de entorno:** `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE`

## Configuración de TLS

Certificados de entrada (los propios del servidor, que ven los clientes) y de salida (en qué confía el servidor y qué
presenta al reenviar). [HTTPS y TLS](tls.md) muestra las configuraciones.

```mermaid
flowchart LR
    accTitle: Qué ajustes de TLS se aplican a qué conexión
    C["Cliente o prueba"] -- "TLS de entrada: certificateAuthority*, privateKeyPath, x509CertificatePath, ssl*, tlsMutualAuthentication*" --> M["mock-server"]
    M -- "TLS de salida: forwardProxyTLS*, forwardProxyPrivateKey, forwardProxyCertificateChain, forwardProxyClientCertificatesByHost" --> U["Servicio ascendente"]
    J["Cliente Java"] -- "plano de control: controlPlaneTLS*, tlsMutualAuthenticationCertificateChain" --> M
```

Ambas direcciones usan [`tlsProtocols`](#versiones-del-protocolo-tls).

### TLS de entrada (para las peticiones recibidas)

Salvo que se le dé un certificado propio, el servidor genera uno para cada conexión, firmado por su autoridad
certificadora (CA), con los nombres que usan los clientes como Subject Alternative Names (SAN). La CA es la incluida,
cuya clave privada es pública, salvo que hagas que el servidor genere la suya o le des una.

#### Autoridad certificadora X.509 y clave privada dinámicas de entrada

### Crear dinámicamente la autoridad certificadora X.509 de entrada

Genera un certificado de CA y una clave únicos para este servidor, de modo que confiar en su CA no signifique confiar en
una clave que cualquiera puede descargar. Los dos archivos PEM van en
[`directoryToSaveDynamicSSLCertificate`](#directorio-donde-guardar-la-autoridad-certificadora-x509-y-la-clave-privada-dinámicas-de-entrada),
y se crean solo cuando aún no están allí, de modo que los reinicios con el mismo directorio conservan la misma CA.
[`proxySetup`](#configuración-del-proxy-generar-una-ca-segura-única) fija lo mismo.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.dynamicallyCreateCertificateAuthorityCertificate`
- **Variable de entorno:** `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE`

### Directorio donde guardar la autoridad certificadora X.509 y la clave privada dinámicas de entrada

Dónde se escriben la CA generada (y, con [`preventCertificateDynamicUpdate`](#impedir-la-actualización-dinámica-del-x509-de-entrada), el
certificado generado): el directorio de trabajo por defecto. Se fija antes del arranque: un `PUT` con otro valor se
ignora con una advertencia, de modo que quien llama no pueda elegir dónde escribe el servidor.

- **Tipo** cadena (directorio), **valor predeterminado** `.` (el directorio de trabajo)
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.directoryToSaveDynamicSSLCertificate`
- **Variable de entorno:** `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`

La variable de entorno es `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE`.

### Inicializar TLS de forma proactiva durante el arranque

Prepara TLS al arrancar, no en la primera conexión TLS: entonces se genera una CA, y entonces se cargan las claves y
certificados configurados, de modo que un error en ellos se ve de inmediato.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.proactivelyInitialiseTLS`
- **Variable de entorno:** `MOCKSERVER_PROACTIVELY_INITIALISE_TLS`

### Versiones del protocolo TLS

Las versiones de TLS permitidas, de entrada y de salida, separadas por comas. `TLSv1` y `TLSv1.1` están obsoletas (RFC
8996) y siguen desactivadas salvo que [`tlsAllowInsecureProtocols`](#permitir-protocolos-tls-inseguros) las permita: para un
cliente que solo puede hablar esas, fija esto en `TLSv1,TLSv1.1,TLSv1.2` y aquello en `true`.

- **Tipo** lista, **valor predeterminado** `TLSv1.2,TLSv1.3`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.tlsProtocols`
- **Variable de entorno:** `MOCKSERVER_TLS_PROTOCOLS`

### Permitir protocolos TLS inseguros

Conserva `TLSv1` y `TLSv1.1` cuando [`tlsProtocols`](#versiones-del-protocolo-tls) las lista; de lo contrario se quitan de
ella. Solo para un cliente heredado que no puede hablar TLS 1.2 ni 1.3.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.tlsAllowInsecureProtocols`
- **Variable de entorno:** `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS`

#### Clave privada y X.509 dinámicos de entrada

### Impedir la actualización dinámica del X.509 de entrada

El servidor añade los nombres que ve (el `Host` de las peticiones y de las expectativas, el nombre SNI) a los SAN de su
certificado. Con esto activado usa solo [`sslSubjectAlternativeNameDomains`](#dominios-de-los-subject-alternative-names-del-x509-de-entrada)
y [`sslSubjectAlternativeNameIps`](#ip-de-los-subject-alternative-names-del-x509-de-entrada), y guarda el certificado y la clave que
generó como `Certificate.pem` y `PKCS8PrivateKey.pem` en el directorio de certificados.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.preventCertificateDynamicUpdate`
- **Variable de entorno:** `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE`

### Nombre de dominio del X.509 de entrada

El Common Name del certificado generado, también su primer SAN. Cámbialo cuando los clientes lleguen al servidor por otro
nombre, como el nombre de un servicio de Compose, para tenerlo en el certificado desde el principio.

- **Tipo** cadena, **valor predeterminado** `localhost`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.sslCertificateDomainName`
- **Variable de entorno:** `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME`

### Dominios de los subject alternative names del X.509 de entrada

Los nombres de dominio que siempre están en el certificado generado, separados por comas: `localhost,inventory.test`.

- **Tipo** lista, **valor predeterminado** `localhost`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.sslSubjectAlternativeNameDomains`
- **Variable de entorno:** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS`

Una `Configuration` de Java puede añadir a la lista (`addSslSubjectAlternativeNameDomains(String...)`) o vaciarla
(`clearSslSubjectAlternativeNameDomains()`) en lugar de sustituirla.

### IP de los subject alternative names del X.509 de entrada

Las direcciones IP que siempre están en el certificado generado, separadas por comas.

- **Tipo** lista, **valor predeterminado** `127.0.0.1,0.0.0.0`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.sslSubjectAlternativeNameIps`
- **Variable de entorno:** `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS`

Una `Configuration` de Java tiene `addSslSubjectAlternativeNameIps(String...)` y `clearSslSubjectAlternativeNameIps()`.

### Máximo de subject alternative names dinámicos

El mayor número de nombres que el servidor añade a su certificado a partir de lo que ve (SNI, `Host`), y cada adición
crea un certificado nuevo. Superado, sale el nombre añadido más antiguo, con una advertencia, de modo que muchos nombres
distintos no puedan hacer crecer el certificado sin límite (y más allá de lo que cabe en un handshake). Los nombres
configurados, `localhost` entre ellos, nunca salen. Súbelo cuando un servidor haga proxy de más de 100 hosts y veas esas
advertencias, o discrepancias de nombre en hosts usados al principio de una sesión larga.

- **Tipo** entero, **valor predeterminado** `100`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.maxSubjectAlternativeNames`
- **Variable de entorno:** `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES`

### Validez del certificado X.509 de entrada (días)

Cuántos días es válido el certificado generado. 397 se mantiene dentro del límite de 825 días de Apple para los
certificados de servidor (iOS 13, macOS 10.15), que los certificados más largos rompen. El servidor genera uno nuevo mucho
antes de que caduque. `0` o menos significa el valor predeterminado. La CA generada conserva su propia vida de diez años.

- **Tipo** entero (días), **valor predeterminado** `397`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.sslCertificateLeafValidityInDays`
- **Variable de entorno:** `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS`

#### Autoridad certificadora X.509 y clave privada de entrada fijas (es decir, personalizadas)

### Clave privada de la autoridad certificadora de entrada fija

Una clave privada de CA propia, en PEM PKCS#8 o PKCS#1, que corresponda a
[`certificateAuthorityCertificate`](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija). Para convertir PKCS#1 en
PKCS#8: `openssl pkcs8 -topk8 -inform PEM -in key_pkcs1.pem -out key_pkcs8.pem -nocrypt`.

- **Tipo** cadena (ruta), **valor predeterminado** la clave de la CA incluida, integrada en el binario
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.certificateAuthorityPrivateKey`
- **Variable de entorno:** `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY`

### Cadena de certificados X.509 de la autoridad certificadora de entrada fija

Un certificado de CA propio, en PEM X.509, que corresponda a la clave de arriba.

-  **Tipo** cadena (ruta), **valor predeterminado** `org/mockserver/socket/CertificateAuthorityCertificate.pem`, la CA incluida, integrada
  en el binario
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.certificateAuthorityCertificate`
- **Variable de entorno:** `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE`

Fijado en un valor en blanco, nombra el directorio de trabajo, que es `/` en la imagen.

#### Clave privada y X.509 de entrada fijos (es decir, personalizados)

### Clave privada de entrada fija

Una clave de servidor propia, un archivo o una ubicación del class path, en PEM PKCS#8 o PKCS#1, para el certificado de
[`x509CertificatePath`](#cadena-de-certificados-x509-de-entrada-fija). Se usa solo cuando ese también está fijado.
[`certificateAuthorityCertificate`](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija) debe ser la CA que firmó
el certificado.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.privateKeyPath`
- **Variable de entorno:** `MOCKSERVER_TLS_PRIVATE_KEY_PATH`

La variable de entorno es `MOCKSERVER_TLS_PRIVATE_KEY_PATH`.

### Cadena de certificados X.509 de entrada fija

El certificado, en PEM X.509, que acompaña a [`privateKeyPath`](#clave-privada-de-entrada-fija); se usa solo cuando ese
también está fijado, y firmado por `certificateAuthorityCertificate`.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.x509CertificatePath`
- **Variable de entorno:** `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`

La variable de entorno es `MOCKSERVER_TLS_X509_CERTIFICATE_PATH`.

#### Autenticación de cliente mTLS de entrada (para las peticiones recibidas)

### Exigir autenticación de cliente mTLS de entrada

Exige un certificado de cliente en cada conexión TLS al servidor. Debe estar firmado por una CA de
[`tlsMutualAuthenticationCertificateChain`](#cadena-de-certificados-x509-de-autenticación-de-cliente-mtls-de-entrada-fija-para-confiar-en-certificados-x509-de-cliente)
o por la propia CA del servidor, nunca por la CA incluida: el servidor se niega a arrancar si mTLS confiara solo en esa
([`tlsMutualAuthenticationAllowBundledCa`](#permitir-que-mtls-de-entrada-confíe-en-la-ca-incluida-inseguro) lista las soluciones).

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.tlsMutualAuthenticationRequired`
- **Variable de entorno:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED`

### Cadena de certificados X.509 de autenticación de cliente mTLS de entrada fija (para confiar en certificados X.509 de cliente)

La cadena de CA, en PEM X.509, un archivo o una ubicación del class path, por la que deben estar firmados los
certificados de cliente cuando [`tlsMutualAuthenticationRequired`](#exigir-autenticación-de-cliente-mtls-de-entrada) está
activado. El cliente Java lee la misma propiedad para las CA en las que confía cuando se conecta al servidor por TLS
([más abajo](#cadena-de-certificados-x509-de-confianza-de-mockserverclient-para-confiar-en-certificados-de-mock-server--balanceador-de-carga)).

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.tlsMutualAuthenticationCertificateChain`
- **Variable de entorno:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`

### Permitir que mTLS de entrada confíe en la CA incluida (inseguro)

Permite que mTLS de entrada confíe en certificados de cliente firmados por la CA incluida. Su clave privada es pública,
así que **cualquiera puede entonces crear un certificado que el servidor acepte**, con cualquier nombre, cumpliendo
cualquier condición de certificado de cliente de tus expectativas: solo para pruebas locales desechables. Mientras está
activado, se registra una advertencia cada vez que la CA incluida pasa a ser de confianza (al arrancar, en un cambio de
configuración, cuando se reconstruye el contexto TLS). Se fija al arrancar.

- **Tipo** booleano, **valor predeterminado** `false`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.tlsMutualAuthenticationAllowBundledCa`
- **Variable de entorno:** `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA`

Sin esto, cuando mTLS confiara en la CA incluida, el servidor se niega a arrancar y `PUT /mockserver/configuration`
responde `400`. En su lugar: da al servidor su propia CA
([`certificateAuthorityCertificate`](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija) y
[`certificateAuthorityPrivateKey`](#clave-privada-de-la-autoridad-certificadora-de-entrada-fija)), fija
[`dynamicallyCreateCertificateAuthorityCertificate`](#crear-dinámicamente-la-autoridad-certificadora-x509-de-entrada), o fija
`tlsMutualAuthenticationCertificateChain` a la CA que firma tus certificados de cliente.

### TLS/mTLS de cliente de salida (para las peticiones reenviadas o con proxy)

### Grupo de certificados de confianza de salida

En qué certificados ascendentes confía el servidor cuando reenvía o hace de proxy por TLS:

| Valor | En qué confía | Comprueba el nombre de host |
| --- | --- | --- |
| `ANY` | todos los certificados (no es seguro) | no |
| `JVM` | las 118 raíces de un almacén de confianza estándar de Java, integrado en el binario | sí, salvo que se [desactive](#verificación-del-nombre-de-host-de-salida) |
| `CUSTOM` | los certificados de [`forwardProxyTLSCustomTrustX509Certificates`](#cadena-de-confianza-de-certificados-x509-de-salida-fija) | sí, salvo que se desactive |

- **Tipo** `ANY`, `JVM` o `CUSTOM`, **valor predeterminado** `ANY`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyTLSX509CertificatesTrustManagerType`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE`

Cuando falla TLS con el servicio ascendente (un certificado no confiable, el certificado de otro host, un servicio
ascendente que no habla TLS o cierra durante el handshake, un handshake más largo que
[`socketConnectionTimeout`](#tiempo-límite-máximo-de-conexión-de-socket-en-milisegundos)), la petición recibe `502 Bad Gateway` con el
motivo como cuerpo, y el fallo se registra con la petición. Un emisor no confiable se lee `TLS with the upstream failed:
SSLHandshakeException: PKIX path building failed: ...`; un servicio ascendente que cierra durante el handshake, que es
como algunos rechazan una versión o un cifrado, se lee `TLS with the upstream failed: SSLHandshakeException: upstream
closed the connection during the TLS handshake`.

### Verificación del nombre de host de salida

Con confianza `JVM` o `CUSTOM`, comprueba que el certificado del servicio ascendente es para el host al que se conecta
el servidor; de lo contrario pasaría cualquier certificado de una CA de confianza, para cualquier host, lo que anula la
comprobación. Desactívalo para llegar a un servicio ascendente cuyo certificado nombra a otro host (habitual en pruebas)
y seguir comprobando su cadena. `ANY` nunca comprueba.

- **Tipo** booleano, **valor predeterminado** `true`
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyTLSHostnameVerificationEnabled`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED`

#### CA X.509, clave privada y X.509 de salida fijos (es decir, personalizados)

### Cadena de confianza de certificados X.509 de salida fija

Los certificados de CA, en PEM X.509, un archivo o una ubicación del class path, que acepta la confianza `CUSTOM`: un
certificado ascendente debe encadenarse a uno de ellos. Se ignora con `ANY` o `JVM`.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyTLSCustomTrustX509Certificates`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES`

### Clave privada de cliente de salida fija

La clave privada, en PEM PKCS#8 o PKCS#1, que presenta el servidor cuando un servicio ascendente pide un certificado de
cliente.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyPrivateKey`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`

Si ella o su cadena de certificados no es PEM válido, todo reenvío TLS recibe `502 Bad Gateway` con `connection to the
upstream could not be set up: RuntimeException: Exception creating SSL context for client`, y el error se registra. Un
reenvío así no se reintenta y no cuenta para el cortacircuitos: nunca se llegó al servicio ascendente. La variable de
entorno es `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY`.

### Cadena de certificados X.509 de cliente de salida fija

La cadena de certificados, en PEM X.509, que acompaña a esa clave.

- **Tipo** cadena (ruta), **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyCertificateChain`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`

La variable de entorno es `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN`.

### Certificado y clave de cliente de salida por host (mTLS)

Un certificado y una clave de cliente distintos por host ascendente: entradas `host=certificateChainPath;privateKeyPath`
separadas por comas, con los hosts comparados sin distinguir mayúsculas. Un host que no está en la lista recibe la clave
y la cadena fijas de arriba o, sin ellas, el propio certificado generado por el servidor.

- **Tipo** cadena, **valor predeterminado** ninguno
- **Propiedad del sistema y clave del archivo de propiedades:** `mockserver.forwardProxyClientCertificatesByHost`
- **Variable de entorno:** `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST`

Por ejemplo
`api.example.com=/certs/api-chain.pem;/certs/api-key.pem,billing.example.com=/certs/billing-chain.pem;/certs/billing-key.pem`.

#### Cliente de mock-server

### Cadena de certificados X.509 de confianza de MockServerClient (para confiar en certificados de mock-server / balanceador de carga)

Para el cliente Java: las CA, en PEM X.509, en las que confía cuando llama al servidor por TLS, por ejemplo a través de un
balanceador de carga que termina TLS con su propio certificado. Es la misma propiedad que la [cadena mTLS de entrada del
servidor](#cadena-de-certificados-x509-de-autenticación-de-cliente-mtls-de-entrada-fija-para-confiar-en-certificados-x509-de-cliente),
`mockserver.tlsMutualAuthenticationCertificateChain` (`MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN`), leída
en la JVM del cliente.


## Índice de propiedades

Todas las propiedades de esta página, por orden alfabético, con la sección que la describe.

| Propiedad | Variable de entorno | Sección |
| --- | --- | --- |
| `mockserver.actionHandlerThreadCount` | `MOCKSERVER_ACTION_HANDLER_THREAD_COUNT` | [Número de hilos del manejador de acciones](#número-de-hilos-del-manejador-de-acciones) |
| `mockserver.alwaysCloseSocketConnections` | `MOCKSERVER_ALWAYS_CLOSE_SOCKET_CONNECTIONS` | [Cerrar siempre la conexión de socket tras la respuesta](#cerrar-siempre-la-conexión-de-socket-tras-la-respuesta) |
| `mockserver.assumeAllRequestsAreHttp` | `MOCKSERVER_ASSUME_ALL_REQUESTS_ARE_HTTP` | [Suponer que todas las peticiones son HTTP](#suponer-que-todas-las-peticiones-son-http) |
| `mockserver.asyncAmqpUri` | `MOCKSERVER_ASYNC_AMQP_URI` | [URI AMQP (RabbitMQ) predeterminado](#uri-amqp-rabbitmq-predeterminado) |
| `mockserver.asyncKafkaBootstrapServers` | `MOCKSERVER_ASYNC_KAFKA_BOOTSTRAP_SERVERS` | [Servidores bootstrap de Kafka predeterminados](#servidores-bootstrap-de-kafka-predeterminados) |
| `mockserver.asyncKafkaSaslJaasConfig` | `MOCKSERVER_ASYNC_KAFKA_SASL_JAAS_CONFIG` | [Configuración JAAS de SASL para Kafka](#configuración-jaas-de-sasl-para-kafka) |
| `mockserver.asyncKafkaSslKeyPassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEY_PASSWORD` | [Almacenes TLS de claves y de confianza de Kafka](#almacenes-tls-de-claves-y-de-confianza-de-kafka) |
| `mockserver.asyncKafkaSslKeystoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_LOCATION` | [Almacenes TLS de claves y de confianza de Kafka](#almacenes-tls-de-claves-y-de-confianza-de-kafka) |
| `mockserver.asyncKafkaSslKeystorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_KEYSTORE_PASSWORD` | [Almacenes TLS de claves y de confianza de Kafka](#almacenes-tls-de-claves-y-de-confianza-de-kafka) |
| `mockserver.asyncKafkaSslTruststoreLocation` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_LOCATION` | [Almacenes TLS de claves y de confianza de Kafka](#almacenes-tls-de-claves-y-de-confianza-de-kafka) |
| `mockserver.asyncKafkaSslTruststorePassword` | `MOCKSERVER_ASYNC_KAFKA_SSL_TRUSTSTORE_PASSWORD` | [Almacenes TLS de claves y de confianza de Kafka](#almacenes-tls-de-claves-y-de-confianza-de-kafka) |
| `mockserver.asyncMqttBrokerUrl` | `MOCKSERVER_ASYNC_MQTT_BROKER_URL` | [URL predeterminada del broker MQTT](#url-predeterminada-del-broker-mqtt) |
| `mockserver.asyncMqttSslKeystoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_LOCATION` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncMqttSslKeystorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_PASSWORD` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncMqttSslKeystoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_KEYSTORE_TYPE` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncMqttSslTruststoreLocation` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_LOCATION` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncMqttSslTruststorePassword` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_PASSWORD` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncMqttSslTruststoreType` | `MOCKSERVER_ASYNC_MQTT_SSL_TRUSTSTORE_TYPE` | [Almacenes TLS de claves y de confianza de MQTT](#almacenes-tls-de-claves-y-de-confianza-de-mqtt) |
| `mockserver.asyncRecordedMessageMaxEntries` | `MOCKSERVER_ASYNC_RECORDED_MESSAGE_MAX_ENTRIES` | [Máximo de mensajes registrados por canal](#máximo-de-mensajes-registrados-por-canal) |
| `mockserver.attachMismatchDiagnosticToResponse` | `MOCKSERVER_ATTACH_MISMATCH_DIAGNOSTIC_TO_RESPONSE` | [Adjuntar el diagnóstico de discrepancia a la respuesta sin coincidencia](#adjuntar-el-diagnóstico-de-discrepancia-a-la-respuesta-sin-coincidencia) |
| `mockserver.attemptToProxyIfNoMatchingExpectation` | `MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION` | [Intentar hacer proxy de la petición si no hay expectativa coincidente](#intentar-hacer-proxy-de-la-petición-si-no-hay-expectativa-coincidente) |
| `mockserver.auditLogFile` | `MOCKSERVER_AUDIT_LOG_FILE` | [Registro de auditoría del plano de control](#registro-de-auditoría-del-plano-de-control) |
| `mockserver.binaryMessageFraming` | `MOCKSERVER_BINARY_MESSAGE_FRAMING` | [Delimitación de mensajes binarios](#delimitación-de-mensajes-binarios) |
| `mockserver.binaryMessageLengthIncludesPrefix` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_INCLUDES_PREFIX` | [La longitud del mensaje binario incluye el prefijo](#la-longitud-del-mensaje-binario-incluye-el-prefijo) |
| `mockserver.binaryMessageLengthPrefixByteOrder` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTE_ORDER` | [Orden de bytes del prefijo de longitud de mensaje binario](#orden-de-bytes-del-prefijo-de-longitud-de-mensaje-binario) |
| `mockserver.binaryMessageLengthPrefixBytes` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_BYTES` | [Bytes del prefijo de longitud de mensaje binario](#bytes-del-prefijo-de-longitud-de-mensaje-binario) |
| `mockserver.binaryMessageLengthPrefixOffset` | `MOCKSERVER_BINARY_MESSAGE_LENGTH_PREFIX_OFFSET` | [Desplazamiento del prefijo de longitud de mensaje binario](#desplazamiento-del-prefijo-de-longitud-de-mensaje-binario) |
| `mockserver.blobStoreAccessKeyId` | `MOCKSERVER_BLOB_STORE_ACCESS_KEY_ID` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreBucket` | `MOCKSERVER_BLOB_STORE_BUCKET` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreConnectionString` | `MOCKSERVER_BLOB_STORE_CONNECTION_STRING` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreContainer` | `MOCKSERVER_BLOB_STORE_CONTAINER` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreEndpoint` | `MOCKSERVER_BLOB_STORE_ENDPOINT` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreKeyPrefix` | `MOCKSERVER_BLOB_STORE_KEY_PREFIX` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreModules` | `MOCKSERVER_BLOB_STORE_MODULES` | [Módulos de almacén de blobs en la nube](#módulos-de-almacén-de-blobs-en-la-nube) |
| `mockserver.blobStoreProjectId` | `MOCKSERVER_BLOB_STORE_PROJECT_ID` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreRegion` | `MOCKSERVER_BLOB_STORE_REGION` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreRestoreTimeoutSeconds` | `MOCKSERVER_BLOB_STORE_RESTORE_TIMEOUT_SECONDS` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreSecretAccessKey` | `MOCKSERVER_BLOB_STORE_SECRET_ACCESS_KEY` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.blobStoreType` | `MOCKSERVER_BLOB_STORE_TYPE` | [Tipo de almacén de blobs](#tipo-de-almacén-de-blobs) |
| `mockserver.breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | [Puntos de interrupción interactivos](#puntos-de-interrupción-interactivos) |
| `mockserver.breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | [Puntos de interrupción interactivos](#puntos-de-interrupción-interactivos) |
| `mockserver.callbackPlugins` | `MOCKSERVER_CALLBACK_PLUGINS` | [Plugins](#plugins) |
| `mockserver.candidateIndexThreshold` | ninguna | [Umbral de activación del índice de candidatos (avanzado)](#umbral-de-activación-del-índice-de-candidatos-avanzado) |
| `mockserver.certificateAuthorityCertificate` | `MOCKSERVER_CERTIFICATE_AUTHORITY_X509_CERTIFICATE` | [Cadena de certificados X.509 de la autoridad certificadora de entrada fija](#cadena-de-certificados-x509-de-la-autoridad-certificadora-de-entrada-fija) |
| `mockserver.certificateAuthorityPrivateKey` | `MOCKSERVER_CERTIFICATE_AUTHORITY_PRIVATE_KEY` | [Clave privada de la autoridad certificadora de entrada fija](#clave-privada-de-la-autoridad-certificadora-de-entrada-fija) |
| `mockserver.chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | [Cortacircuitos de parada automática del caos](#cortacircuitos-de-parada-automática-del-caos) |
| `mockserver.chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | [Cortacircuitos de parada automática del caos](#cortacircuitos-de-parada-automática-del-caos) |
| `mockserver.chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | [Cortacircuitos de parada automática del caos](#cortacircuitos-de-parada-automática-del-caos) |
| `mockserver.clientNioEventLoopThreadCount` | `MOCKSERVER_CLIENT_NIO_EVENT_LOOP_THREAD_COUNT` | [Número de hilos del bucle de eventos del cliente](#número-de-hilos-del-bucle-de-eventos-del-cliente) |
| `mockserver.closestMatchHintEnabled` | `MOCKSERVER_CLOSEST_MATCH_HINT_ENABLED` | [Pista de la coincidencia más cercana en la respuesta sin coincidencia](#pista-de-la-coincidencia-más-cercana-en-la-respuesta-sin-coincidencia) |
| `mockserver.clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | [Clúster activado](#clúster-activado) |
| `mockserver.clusterFanInPeerAuthToken` | `MOCKSERVER_CLUSTER_FAN_IN_PEER_AUTH_TOKEN` | [Token de autenticación de los pares del fan-in del clúster](#token-de-autenticación-de-los-pares-del-fan-in-del-clúster) |
| `mockserver.clusterName` | `MOCKSERVER_CLUSTER_NAME` | [Nombre del clúster](#nombre-del-clúster) |
| `mockserver.clusterSharedTimesEnabled` | `MOCKSERVER_CLUSTER_SHARED_TIMES_ENABLED` | [Tiempos compartidos del clúster activados](#tiempos-compartidos-del-clúster-activados) |
| `mockserver.clusterTransportConfig` | `MOCKSERVER_CLUSTER_TRANSPORT_CONFIG` | [Configuración de transporte del clúster](#configuración-de-transporte-del-clúster) |
| `mockserver.clusterVerifyFanIn` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN` | [Fan-in de verificación del clúster](#fan-in-de-verificación-del-clúster) |
| `mockserver.clusterVerifyFanInPeers` | `MOCKSERVER_CLUSTER_VERIFY_FAN_IN_PEERS` | [Pares del fan-in de verificación del clúster](#pares-del-fan-in-de-verificación-del-clúster) |
| `mockserver.compactLogFormat` | `MOCKSERVER_COMPACT_LOG_FORMAT` | [Formato de registro compacto](#formato-de-registro-compacto) |
| `mockserver.connectionDelayMillis` | `MOCKSERVER_CONNECTION_DELAY_MILLIS` | [Retraso de conexión](#retraso-de-conexión) |
| `mockserver.connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | [Fallos del ciclo de vida de la conexión y simulación de expulsión](#fallos-del-ciclo-de-vida-de-la-conexión-y-simulación-de-expulsión) |
| `mockserver.connectionLifecycleChaosEnabled` | `MOCKSERVER_CONNECTION_LIFECYCLE_CHAOS_ENABLED` | [Fallos del ciclo de vida de la conexión y simulación de expulsión](#fallos-del-ciclo-de-vida-de-la-conexión-y-simulación-de-expulsión) |
| `mockserver.controlPlaneAuditEnabled` | `MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED` | [Registro de auditoría del plano de control](#registro-de-auditoría-del-plano-de-control) |
| `mockserver.controlPlaneAuditMaxEntries` | `MOCKSERVER_CONTROL_PLANE_AUDIT_MAX_ENTRIES` | [Registro de auditoría del plano de control](#registro-de-auditoría-del-plano-de-control) |
| `mockserver.controlPlaneAuditReads` | `MOCKSERVER_CONTROL_PLANE_AUDIT_READS` | [Registro de auditoría del plano de control](#registro-de-auditoría-del-plano-de-control) |
| `mockserver.controlPlaneAuthorizationEnabled` | `MOCKSERVER_CONTROL_PLANE_AUTHORIZATION_ENABLED` | [Autorización del plano de control](#autorización-del-plano-de-control) |
| `mockserver.controlPlaneBasicAuthenticationAllowInsecure` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_ALLOW_INSECURE` | [Autenticación básica del plano de control: permitir conexiones inseguras (solo para pruebas)](#autenticación-básica-del-plano-de-control-permitir-conexiones-inseguras-solo-para-pruebas) |
| `mockserver.controlPlaneBasicAuthenticationCredentials` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_CREDENTIALS` | [Credenciales de la autenticación básica del plano de control](#credenciales-de-la-autenticación-básica-del-plano-de-control) |
| `mockserver.controlPlaneBasicAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_REQUIRED` | [Autenticación básica del plano de control activada](#autenticación-básica-del-plano-de-control-activada) |
| `mockserver.controlPlaneBasicAuthenticationUsersFile` | `MOCKSERVER_CONTROL_PLANE_BASIC_AUTHENTICATION_USERS_FILE` | [Archivo de usuarios de la autenticación básica del plano de control](#archivo-de-usuarios-de-la-autenticación-básica-del-plano-de-control) |
| `mockserver.controlPlaneCorsAllowOrigin` | `MOCKSERVER_CONTROL_PLANE_CORS_ALLOW_ORIGIN` | [CORS allow origin del plano de control](#cors-allow-origin-del-plano-de-control) |
| `mockserver.controlPlaneJWTAuthenticationExpectedAudience` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_EXPECTED_AUDIENCE` | [Audiencia requerida de la autenticación JWT del plano de control](#audiencia-requerida-de-la-autenticación-jwt-del-plano-de-control) |
| `mockserver.controlPlaneJWTAuthenticationJWKSource` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_JWK_SOURCE` | [Origen JWK de la autenticación JWT del plano de control](#origen-jwk-de-la-autenticación-jwt-del-plano-de-control) |
| `mockserver.controlPlaneJWTAuthenticationMatchingClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_MATCHING_CLAIMS` | [Claims coincidentes de la autenticación JWT del plano de control](#claims-coincidentes-de-la-autenticación-jwt-del-plano-de-control) |
| `mockserver.controlPlaneJWTAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED` | [Autenticación JWT del plano de control activada](#autenticación-jwt-del-plano-de-control-activada) |
| `mockserver.controlPlaneJWTAuthenticationRequiredClaims` | `MOCKSERVER_CONTROL_PLANE_JWT_AUTHENTICATION_REQUIRED_CLAIMS` | [Claims requeridos de la autenticación JWT del plano de control](#claims-requeridos-de-la-autenticación-jwt-del-plano-de-control) |
| `mockserver.controlPlaneOidcAudience` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUDIENCE` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlaneOidcAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_OIDC_AUTHENTICATION_REQUIRED` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlaneOidcIssuer` | `MOCKSERVER_CONTROL_PLANE_OIDC_ISSUER` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlaneOidcJwksUri` | `MOCKSERVER_CONTROL_PLANE_OIDC_JWKS_URI` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlaneOidcRequiredScopes` | `MOCKSERVER_CONTROL_PLANE_OIDC_REQUIRED_SCOPES` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlaneOidcScopeClaim` | `MOCKSERVER_CONTROL_PLANE_OIDC_SCOPE_CLAIM` | [Autenticación OIDC del plano de control](#autenticación-oidc-del-plano-de-control) |
| `mockserver.controlPlanePrivateKeyPath` | `MOCKSERVER_CONTROL_PLANE_TLS_PRIVATE_KEY_PATH` | [Clave privada de cliente de la autenticación mTLS del plano de control](#clave-privada-de-cliente-de-la-autenticación-mtls-del-plano-de-control) |
| `mockserver.controlPlaneScopeMapping` | `MOCKSERVER_CONTROL_PLANE_SCOPE_MAPPING` | [Autorización del plano de control](#autorización-del-plano-de-control) |
| `mockserver.controlPlaneTLSMutualAuthenticationCAChain` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [Cadena de CA de la autenticación mTLS del plano de control](#cadena-de-ca-de-la-autenticación-mtls-del-plano-de-control) |
| `mockserver.controlPlaneTLSMutualAuthenticationRequired` | `MOCKSERVER_CONTROL_PLANE_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [Autenticación mTLS del plano de control activada](#autenticación-mtls-del-plano-de-control-activada) |
| `mockserver.controlPlaneTrustedHostSuffixes` | `MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES` | [Sufijos de host de confianza del plano de control](#sufijos-de-host-de-confianza-del-plano-de-control) |
| `mockserver.controlPlaneX509CertificatePath` | `MOCKSERVER_CONTROL_PLANE_TLS_X509_CERTIFICATE_PATH` | [Certificado de cliente de la autenticación mTLS del plano de control](#certificado-de-cliente-de-la-autenticación-mtls-del-plano-de-control) |
| `mockserver.corsAllowCredentials` | `MOCKSERVER_CORS_ALLOW_CREDENTIALS` | [Valor de CORS allow credentials](#valor-de-cors-allow-credentials) |
| `mockserver.corsAllowHeaders` | `MOCKSERVER_CORS_ALLOW_HEADERS` | [Valor de CORS allow headers](#valor-de-cors-allow-headers) |
| `mockserver.corsAllowMethods` | `MOCKSERVER_CORS_ALLOW_METHODS` | [Valor de CORS allow methods](#valor-de-cors-allow-methods) |
| `mockserver.corsAllowOrigin` | `MOCKSERVER_CORS_ALLOW_ORIGIN` | [Valor de CORS allow origin](#valor-de-cors-allow-origin) |
| `mockserver.corsMaxAgeInSeconds` | `MOCKSERVER_CORS_MAX_AGE_IN_SECONDS` | [Valor de CORS max age](#valor-de-cors-max-age) |
| `mockserver.customJsonUnitMatchersClass` | `MOCKSERVER_CUSTOM_JSON_UNIT_MATCHERS_CLASS` | [Comparadores de cuerpo JSON personalizados](#comparadores-de-cuerpo-json-personalizados) |
| `mockserver.dashboardAnalyticsDistribution` | `MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION` | [Distribución de la analítica del panel](#distribución-de-la-analítica-del-panel) |
| `mockserver.dashboardAnalyticsEnabled` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENABLED` | [Analítica del panel activada](#analítica-del-panel-activada) |
| `mockserver.dashboardAnalyticsEndpoint` | `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` | [Endpoint de la analítica del panel](#endpoint-de-la-analítica-del-panel) |
| `mockserver.dashboardAnalyticsKey` | `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` | [Clave de la analítica del panel](#clave-de-la-analítica-del-panel) |
| `mockserver.dataPlaneApiKeyAuthenticationHeader` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_HEADER` | [Nombre de la cabecera de clave de API del plano de datos](#nombre-de-la-cabecera-de-clave-de-api-del-plano-de-datos) |
| `mockserver.dataPlaneApiKeyAuthenticationValue` | `MOCKSERVER_DATA_PLANE_API_KEY_AUTHENTICATION_VALUE` | [Valor de la clave de API del plano de datos](#valor-de-la-clave-de-api-del-plano-de-datos) |
| `mockserver.dataPlaneAuthenticationRequired` | `MOCKSERVER_DATA_PLANE_AUTHENTICATION_REQUIRED` | [Exigir autenticación en los endpoints simulados](#exigir-autenticación-en-los-endpoints-simulados) |
| `mockserver.dataPlaneBasicAuthenticationPassword` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_PASSWORD` | [Contraseña de autenticación básica del plano de datos](#contraseña-de-autenticación-básica-del-plano-de-datos) |
| `mockserver.dataPlaneBasicAuthenticationRealm` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_REALM` | [Realm de autenticación básica del plano de datos](#realm-de-autenticación-básica-del-plano-de-datos) |
| `mockserver.dataPlaneBasicAuthenticationUsername` | `MOCKSERVER_DATA_PLANE_BASIC_AUTHENTICATION_USERNAME` | [Usuario de autenticación básica del plano de datos](#usuario-de-autenticación-básica-del-plano-de-datos) |
| `mockserver.dataPlaneBearerAuthenticationToken` | `MOCKSERVER_DATA_PLANE_BEARER_AUTHENTICATION_TOKEN` | [Token de autenticación Bearer del plano de datos](#token-de-autenticación-bearer-del-plano-de-datos) |
| `mockserver.deduplicateRecordedExpectations` | `MOCKSERVER_DEDUPLICATE_RECORDED_EXPECTATIONS` | [Deduplicar las expectativas grabadas](#deduplicar-las-expectativas-grabadas) |
| `mockserver.defaultResponseHeaders` | `MOCKSERVER_DEFAULT_RESPONSE_HEADERS` | [Cabeceras de respuesta predeterminadas](#cabeceras-de-respuesta-predeterminadas) |
| `mockserver.detailedMatchFailures` | `MOCKSERVER_DETAILED_MATCH_FAILURES` | [Fallos de coincidencia detallados](#fallos-de-coincidencia-detallados) |
| `mockserver.detailedVerificationFailures` | `MOCKSERVER_DETAILED_VERIFICATION_FAILURES` | [Fallos de verificación detallados](#fallos-de-verificación-detallados) |
| `mockserver.devMode` | `MOCKSERVER_DEV_MODE` | [Modo dev](#modo-dev) |
| `mockserver.directoryToSaveDynamicSSLCertificate` | `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE` | [Directorio donde guardar la autoridad certificadora X.509 y la clave privada dinámicas de entrada](#directorio-donde-guardar-la-autoridad-certificadora-x509-y-la-clave-privada-dinámicas-de-entrada) |
| `mockserver.disableLogging` | `MOCKSERVER_DISABLE_LOGGING` | [Desactivar todo el registro](#desactivar-todo-el-registro) |
| `mockserver.disableSystemOut` | `MOCKSERVER_DISABLE_SYSTEM_OUT` | [Desactivar el registro en la salida estándar](#desactivar-el-registro-en-la-salida-estándar) |
| `mockserver.dnsEnabled` | `MOCKSERVER_DNS_ENABLED` | [Activar la simulación de DNS](#activar-la-simulación-de-dns) |
| `mockserver.dnsPort` | `MOCKSERVER_DNS_PORT` | [Puerto DNS](#puerto-dns) |
| `mockserver.driftAlertCooldownMillis` | `MOCKSERVER_DRIFT_ALERT_COOLDOWN_MILLIS` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftAlertSeverityThreshold` | `MOCKSERVER_DRIFT_ALERT_SEVERITY_THRESHOLD` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftAlertWebhookEnabled` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_ENABLED` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftAlertWebhookUrl` | `MOCKSERVER_DRIFT_ALERT_WEBHOOK_URL` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftDetectionEnabled` | `MOCKSERVER_DRIFT_DETECTION_ENABLED` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftResponseTimeThresholdMs` | `MOCKSERVER_DRIFT_RESPONSE_TIME_THRESHOLD_MS` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftSampleRate` | `MOCKSERVER_DRIFT_SAMPLE_RATE` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.driftSemanticAnalysisEnabled` | `MOCKSERVER_DRIFT_SEMANTIC_ANALYSIS_ENABLED` | [Detección de deriva](#detección-de-deriva) |
| `mockserver.dynamicallyCreateCertificateAuthorityCertificate` | `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE` | [Crear dinámicamente la autoridad certificadora X.509 de entrada](#crear-dinámicamente-la-autoridad-certificadora-x509-de-entrada) |
| `mockserver.enableCORSForAllResponses` | `MOCKSERVER_ENABLE_CORS_FOR_ALL_RESPONSES` | [Activar CORS para todas las respuestas](#activar-cors-para-todas-las-respuestas) |
| `mockserver.enableCORSForAPI` | `MOCKSERVER_ENABLE_CORS_FOR_API` | [Activar CORS para la API REST de mock-server](#activar-cors-para-la-api-rest-de-mock-server) |
| `mockserver.enforceResponseValidationForMocks` | `MOCKSERVER_ENFORCE_RESPONSE_VALIDATION_FOR_MOCKS` | [Forzar la validación de respuestas de los mocks](#forzar-la-validación-de-respuestas-de-los-mocks) |
| `mockserver.extensionAdminMaxInFlight` | `MOCKSERVER_EXTENSION_ADMIN_MAX_IN_FLIGHT` | [Límite de rutas de administración de las extensiones](#límite-de-rutas-de-administración-de-las-extensiones) |
| `mockserver.extensionAdminTimeoutMillis` | `MOCKSERVER_EXTENSION_ADMIN_TIMEOUT_MILLIS` | [Tiempo límite de las rutas de administración de las extensiones](#tiempo-límite-de-las-rutas-de-administración-de-las-extensiones) |
| `mockserver.extensionDataPlaneMaxInFlight` | `MOCKSERVER_EXTENSION_DATA_PLANE_MAX_IN_FLIGHT` | [Máximo en vuelo de los filtros de petición y transformadores de respuesta de las extensiones](#máximo-en-vuelo-de-los-filtros-de-petición-y-transformadores-de-respuesta-de-las-extensiones) |
| `mockserver.extensionDataPlaneTimeoutMillis` | `MOCKSERVER_EXTENSION_DATA_PLANE_TIMEOUT_MILLIS` | [Tiempo límite de los filtros de petición y transformadores de respuesta de las extensiones](#tiempo-límite-de-los-filtros-de-petición-y-transformadores-de-respuesta-de-las-extensiones) |
| `mockserver.extensionHelperMaxInFlight` | `MOCKSERVER_EXTENSION_HELPER_MAX_IN_FLIGHT` | [Máximo de ayudantes de extensiones en vuelo](#máximo-de-ayudantes-de-extensiones-en-vuelo) |
| `mockserver.extensionHelperTimeoutMillis` | `MOCKSERVER_EXTENSION_HELPER_TIMEOUT_MILLIS` | [Tiempo límite de los ayudantes de las extensiones](#tiempo-límite-de-los-ayudantes-de-las-extensiones) |
| `mockserver.extensionListenerMaxBytes` | `MOCKSERVER_EXTENSION_LISTENER_MAX_BYTES` | [Bytes máximos de los listeners de las extensiones](#bytes-máximos-de-los-listeners-de-las-extensiones) |
| `mockserver.extensionListenerQueueSize` | `MOCKSERVER_EXTENSION_LISTENER_QUEUE_SIZE` | [Tamaño de la cola de listeners de las extensiones](#tamaño-de-la-cola-de-listeners-de-las-extensiones) |
| `mockserver.extensions` | `MOCKSERVER_EXTENSIONS` | [Extensiones](#extensiones) |
| `mockserver.extensionScanning` | `MOCKSERVER_EXTENSION_SCANNING` | [Búsqueda de extensiones](#búsqueda-de-extensiones) |
| `mockserver.extensionStartTimeoutMillis` | `MOCKSERVER_EXTENSION_START_TIMEOUT_MILLIS` | [Tiempo límite de inicio de las extensiones](#tiempo-límite-de-inicio-de-las-extensiones) |
| `mockserver.failOnInitializationError` | `MOCKSERVER_FAIL_ON_INITIALIZATION_ERROR` | [Fallar ante un error de inicialización](#fallar-ante-un-error-de-inicialización) |
| `mockserver.failVerificationOnEvictedLog` | `MOCKSERVER_FAIL_VERIFICATION_ON_EVICTED_LOG` | [Hacer fallar la verificación cuando el registro de eventos ha descartado entradas](#hacer-fallar-la-verificación-cuando-el-registro-de-eventos-ha-descartado-entradas) |
| `mockserver.fixtureBodyRedactFields` | `MOCKSERVER_FIXTURE_BODY_REDACT_FIELDS` | [Grabación y reproducción de fixtures LLM (VCR)](#grabación-y-reproducción-de-fixtures-llm-vcr) |
| `mockserver.forwardAdjustHostHeader` | `MOCKSERVER_FORWARD_ADJUST_HOST_HEADER` | [Ajustar automáticamente la cabecera Host al reenviar](#ajustar-automáticamente-la-cabecera-host-al-reenviar) |
| `mockserver.forwardBinaryServerFirstWaitMillis` | `MOCKSERVER_FORWARD_BINARY_SERVER_FIRST_WAIT_MILLIS` | [Espera del primer mensaje del servidor en reenvío binario](#espera-del-primer-mensaje-del-servidor-en-reenvío-binario) |
| `mockserver.forwardConnectionPoolEnabled` | `MOCKSERVER_FORWARD_CONNECTION_POOL_ENABLED` | [Reutilizar conexiones ascendentes (pool de conexiones)](#reutilizar-conexiones-ascendentes-pool-de-conexiones) |
| `mockserver.forwardConnectionPoolIdleTimeoutMillis` | `MOCKSERVER_FORWARD_CONNECTION_POOL_IDLE_TIMEOUT_MILLIS` | [Tiempo límite de las conexiones inactivas del pool en milisegundos](#tiempo-límite-de-las-conexiones-inactivas-del-pool-en-milisegundos) |
| `mockserver.forwardConnectionPoolKeepAlive` | `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | [Mantener calientes las conexiones del pool bajo carga sostenida](#mantener-calientes-las-conexiones-del-pool-bajo-carga-sostenida) |
| `mockserver.forwardConnectionPoolMaxIdlePerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_IDLE_PER_KEY` | [Máximo de conexiones inactivas en el pool por servicio ascendente](#máximo-de-conexiones-inactivas-en-el-pool-por-servicio-ascendente) |
| `mockserver.forwardConnectionPoolMaxTotalPerKey` | `MOCKSERVER_FORWARD_CONNECTION_POOL_MAX_TOTAL_PER_KEY` | [Máximo de conexiones calientes en el pool por servicio ascendente](#máximo-de-conexiones-calientes-en-el-pool-por-servicio-ascendente) |
| `mockserver.forwardCredentialHeadersByHost` | `MOCKSERVER_FORWARD_CREDENTIAL_HEADERS_BY_HOST` | [Credenciales para peticiones reenviadas](#credenciales-para-peticiones-reenviadas) |
| `mockserver.forwardDefaultHostHeader` | `MOCKSERVER_FORWARD_DEFAULT_HOST_HEADER` | [Cabecera Host predeterminada para peticiones reenviadas](#cabecera-host-predeterminada-para-peticiones-reenviadas) |
| `mockserver.forwardHttpProxy` | `MOCKSERVER_FORWARD_HTTP_PROXY` | [Proxy HTTP para peticiones reenviadas](#proxy-http-para-peticiones-reenviadas) |
| `mockserver.forwardHttpsProxy` | `MOCKSERVER_FORWARD_HTTPS_PROXY` | [Proxy HTTPS para peticiones reenviadas](#proxy-https-para-peticiones-reenviadas) |
| `mockserver.forwardLoopMaxHops` | `MOCKSERVER_FORWARD_LOOP_MAX_HOPS` | [Límite de bucles de reenvío](#límite-de-bucles-de-reenvío) |
| `mockserver.forwardProxyAllowedHosts` | `MOCKSERVER_FORWARD_PROXY_ALLOWED_HOSTS` | [Hosts a los que se permite el reenvío](#hosts-a-los-que-se-permite-el-reenvío) |
| `mockserver.forwardProxyAuthenticationPassword` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_PASSWORD` | [Contraseña de autenticación de proxy para peticiones reenviadas](#contraseña-de-autenticación-de-proxy-para-peticiones-reenviadas) |
| `mockserver.forwardProxyAuthenticationUsername` | `MOCKSERVER_FORWARD_PROXY_AUTHENTICATION_USERNAME` | [Usuario de autenticación de proxy para peticiones reenviadas](#usuario-de-autenticación-de-proxy-para-peticiones-reenviadas) |
| `mockserver.forwardProxyBlockPrivateNetworks` | `MOCKSERVER_FORWARD_PROXY_BLOCK_PRIVATE_NETWORKS` | [Bloquear el reenvío a redes privadas (protección contra SSRF)](#bloquear-el-reenvío-a-redes-privadas-protección-contra-ssrf) |
| `mockserver.forwardProxyCertificateChain` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATE_CHAIN` | [Cadena de certificados X.509 de cliente de salida fija](#cadena-de-certificados-x509-de-cliente-de-salida-fija) |
| `mockserver.forwardProxyCircuitBreakerEnabled` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_ENABLED` | [Cortacircuitos del servicio ascendente](#cortacircuitos-del-servicio-ascendente) |
| `mockserver.forwardProxyCircuitBreakerFailureThreshold` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_FAILURE_THRESHOLD` | [Umbral de fallos del cortacircuitos](#umbral-de-fallos-del-cortacircuitos) |
| `mockserver.forwardProxyCircuitBreakerWindowMillis` | `MOCKSERVER_FORWARD_PROXY_CIRCUIT_BREAKER_WINDOW_MILLIS` | [Ventana de apertura del cortacircuitos en milisegundos](#ventana-de-apertura-del-cortacircuitos-en-milisegundos) |
| `mockserver.forwardProxyClientCertificatesByHost` | `MOCKSERVER_FORWARD_PROXY_CLIENT_CERTIFICATES_BY_HOST` | [Certificado y clave de cliente de salida por host (mTLS)](#certificado-y-clave-de-cliente-de-salida-por-host-mtls) |
| `mockserver.forwardProxyDeniedHosts` | `MOCKSERVER_FORWARD_PROXY_DENIED_HOSTS` | [Hosts a los que se deniega el reenvío](#hosts-a-los-que-se-deniega-el-reenvío) |
| `mockserver.forwardProxyHttp2Enabled` | `MOCKSERVER_FORWARD_PROXY_HTTP2_ENABLED` | [Reenviar peticiones ascendentes con HTTP/2](#reenviar-peticiones-ascendentes-con-http2) |
| `mockserver.forwardProxyHttp2Upgrade` | `MOCKSERVER_FORWARD_PROXY_HTTP2_UPGRADE` | [Actualizar las peticiones reenviadas a HTTP/2](#actualizar-las-peticiones-reenviadas-a-http2) |
| `mockserver.forwardProxyPrivateKey` | `MOCKSERVER_FORWARD_PROXY_TLS_PRIVATE_KEY` | [Clave privada de cliente de salida fija](#clave-privada-de-cliente-de-salida-fija) |
| `mockserver.forwardProxyRetryBackoffMillis` | `MOCKSERVER_FORWARD_PROXY_RETRY_BACKOFF_MILLIS` | [Espera entre reintentos en milisegundos](#espera-entre-reintentos-en-milisegundos) |
| `mockserver.forwardProxyRetryCount` | `MOCKSERVER_FORWARD_PROXY_RETRY_COUNT` | [Reintentar peticiones reenviadas ante un fallo transitorio](#reintentar-peticiones-reenviadas-ante-un-fallo-transitorio) |
| `mockserver.forwardProxyTLSCustomTrustX509Certificates` | `MOCKSERVER_FORWARD_PROXY_TLS_CUSTOM_TRUST_X509_CERTIFICATES` | [Cadena de confianza de certificados X.509 de salida fija](#cadena-de-confianza-de-certificados-x509-de-salida-fija) |
| `mockserver.forwardProxyTLSHostnameVerificationEnabled` | `MOCKSERVER_FORWARD_PROXY_TLS_HOSTNAME_VERIFICATION_ENABLED` | [Verificación del nombre de host de salida](#verificación-del-nombre-de-host-de-salida) |
| `mockserver.forwardProxyTLSX509CertificatesTrustManagerType` | `MOCKSERVER_FORWARD_PROXY_TLS_X509_CERTIFICATES_TRUST_MANAGER_TYPE` | [Grupo de certificados de confianza de salida](#grupo-de-certificados-de-confianza-de-salida) |
| `mockserver.forwardSocketKeepAlive` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE` | [Keep-alive TCP de las conexiones ascendentes](#keep-alive-tcp-de-las-conexiones-ascendentes) |
| `mockserver.forwardSocketKeepAliveCount` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_COUNT` | [Número de sondas del keep-alive TCP de las conexiones ascendentes](#número-de-sondas-del-keep-alive-tcp-de-las-conexiones-ascendentes) |
| `mockserver.forwardSocketKeepAliveIdleSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_IDLE_SECONDS` | [Segundos de inactividad del keep-alive TCP de las conexiones ascendentes](#segundos-de-inactividad-del-keep-alive-tcp-de-las-conexiones-ascendentes) |
| `mockserver.forwardSocketKeepAliveIntervalSeconds` | `MOCKSERVER_FORWARD_SOCKET_KEEP_ALIVE_INTERVAL_SECONDS` | [Intervalo en segundos del keep-alive TCP de las conexiones ascendentes](#intervalo-en-segundos-del-keep-alive-tcp-de-las-conexiones-ascendentes) |
| `mockserver.forwardSocksProxy` | `MOCKSERVER_FORWARD_SOCKS_PROXY` | [Proxy SOCKS para peticiones reenviadas](#proxy-socks-para-peticiones-reenviadas) |
| `mockserver.generateRealisticExampleValues` | `MOCKSERVER_GENERATE_REALISTIC_EXAMPLE_VALUES` | [Generar valores de ejemplo realistas](#generar-valores-de-ejemplo-realistas) |
| `mockserver.globalResponseDelayMillis` | `MOCKSERVER_GLOBAL_RESPONSE_DELAY_MILLIS` | [Retraso global de respuesta](#retraso-global-de-respuesta) |
| `mockserver.grpcBidiStreamingEnabled` | `MOCKSERVER_GRPC_BIDI_STREAMING_ENABLED` | [Streaming bidireccional de gRPC activado](#streaming-bidireccional-de-grpc-activado) |
| `mockserver.grpcDescriptorDirectory` | `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` | [Directorio de descriptores gRPC](#directorio-de-descriptores-grpc) |
| `mockserver.grpcEnabled` | `MOCKSERVER_GRPC_ENABLED` | [Activar la compatibilidad con gRPC](#activar-la-compatibilidad-con-grpc) |
| `mockserver.grpcProtocPath` | `MOCKSERVER_GRPC_PROTOC_PATH` | [Ruta de protoc de gRPC](#ruta-de-protoc-de-grpc) |
| `mockserver.grpcProtoDirectory` | `MOCKSERVER_GRPC_PROTO_DIRECTORY` | [Directorio de fuentes proto de gRPC](#directorio-de-fuentes-proto-de-grpc) |
| `mockserver.http2Enabled` | `MOCKSERVER_HTTP2_ENABLED` | [HTTP/2 activado](#http2-activado) |
| `mockserver.http3AdvertiseAltSvc` | `MOCKSERVER_HTTP3_ADVERTISE_ALT_SVC` | [Anunciar alt-svc de HTTP/3](#anunciar-alt-svc-de-http3) |
| `mockserver.http3AltSvcMaxAge` | `MOCKSERVER_HTTP3_ALT_SVC_MAX_AGE` | [Edad máxima de alt-svc de HTTP/3](#edad-máxima-de-alt-svc-de-http3) |
| `mockserver.http3ConnectUdpAllowedTargets` | `MOCKSERVER_HTTP3_CONNECT_UDP_ALLOWED_TARGETS` | [Destinos permitidos de CONNECT-UDP (MASQUE) de HTTP/3](#destinos-permitidos-de-connect-udp-masque-de-http3) |
| `mockserver.http3ConnectUdpEnabled` | `MOCKSERVER_HTTP3_CONNECT_UDP_ENABLED` | [CONNECT-UDP (MASQUE) de HTTP/3 activado](#connect-udp-masque-de-http3-activado) |
| `mockserver.http3InitialMaxData` | `MOCKSERVER_HTTP3_INITIAL_MAX_DATA` | [Datos máximos iniciales de HTTP/3](#datos-máximos-iniciales-de-http3) |
| `mockserver.http3InitialMaxStreamDataBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAM_DATA_BIDIRECTIONAL` | [Datos máximos iniciales por stream de HTTP/3 (bidireccional)](#datos-máximos-iniciales-por-stream-de-http3-bidireccional) |
| `mockserver.http3InitialMaxStreamsBidirectional` | `MOCKSERVER_HTTP3_INITIAL_MAX_STREAMS_BIDIRECTIONAL` | [Streams máximos iniciales de HTTP/3 (bidireccional)](#streams-máximos-iniciales-de-http3-bidireccional) |
| `mockserver.http3MaxIdleTimeout` | `MOCKSERVER_HTTP3_MAX_IDLE_TIMEOUT` | [Tiempo máximo de inactividad de HTTP/3](#tiempo-máximo-de-inactividad-de-http3) |
| `mockserver.http3Port` | `MOCKSERVER_HTTP3_PORT` | [Puerto HTTP/3 (QUIC)](#puerto-http3-quic) |
| `mockserver.http3QpackMaxTableCapacity` | `MOCKSERVER_HTTP3_QPACK_MAX_TABLE_CAPACITY` | [Capacidad máxima de la tabla QPACK de HTTP/3](#capacidad-máxima-de-la-tabla-qpack-de-http3) |
| `mockserver.inboundConnectionIdleTimeoutMillis` | `MOCKSERVER_INBOUND_CONNECTION_IDLE_TIMEOUT_MILLIS` | [Tiempo límite de conexión inactiva](#tiempo-límite-de-conexión-inactiva) |
| `mockserver.initializationClass` | `MOCKSERVER_INITIALIZATION_CLASS` | [Clase de inicialización de expectativas](#clase-de-inicialización-de-expectativas) |
| `mockserver.initializationJsonPath` | `MOCKSERVER_INITIALIZATION_JSON_PATH` | [Ruta del archivo JSON de inicialización de expectativas](#ruta-del-archivo-json-de-inicialización-de-expectativas) |
| `mockserver.initializationOpenAPIPath` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` | [Ruta del archivo OpenAPI de inicialización de expectativas](#ruta-del-archivo-openapi-de-inicialización-de-expectativas) |
| `mockserver.javascriptAllowedClasses` | `MOCKSERVER_JAVASCRIPT_ALLOWED_CLASSES` | [Permitir solo clases concretas en plantillas javascript](#permitir-solo-clases-concretas-en-plantillas-javascript) |
| `mockserver.javascriptDisallowedClasses` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_CLASSES` | [Desactivar clases en plantillas javascript](#desactivar-clases-en-plantillas-javascript) |
| `mockserver.javascriptDisallowedText` | `MOCKSERVER_JAVASCRIPT_DISALLOWED_TEXT` | [Restringir el contenido permitido en plantillas javascript](#restringir-el-contenido-permitido-en-plantillas-javascript) |
| `mockserver.javascriptTemplateExecutionTimeout` | `MOCKSERVER_JAVASCRIPT_TEMPLATE_EXECUTION_TIMEOUT` | [Tiempo límite de ejecución de plantillas JavaScript](#tiempo-límite-de-ejecución-de-plantillas-javascript) |
| `mockserver.jsonSchemaAllowRemoteRefs` | ninguna | [Resolución remota de \$ref en JSON Schema](#resolución-remota-de-ref-en-json-schema) |
| `mockserver.launchUIForLogLevelDebug` | `MOCKSERVER_LAUNCH_UI_FOR_LOG_LEVEL_DEBUG` | [ClientAndServer abre la interfaz con el nivel de registro DEBUG](#clientandserver-abre-la-interfaz-con-el-nivel-de-registro-debug) |
| `mockserver.livenessHttpGetPath` | `MOCKSERVER_LIVENESS_HTTP_GET_PATH` | [Ruta para las sondas HTTP GET de liveness / healthcheck](#ruta-para-las-sondas-http-get-de-liveness--healthcheck) |
| `mockserver.llmApiKey` | `MOCKSERVER_LLM_API_KEY` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmBackendsConfig` | `MOCKSERVER_LLM_BACKENDS_CONFIG` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmBaseUrl` | `MOCKSERVER_LLM_BASE_URL` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmCostBudgetUsd` | `MOCKSERVER_LLM_COST_BUDGET_USD` | [Métricas de tokens y coste de LLM](#métricas-de-tokens-y-coste-de-llm) |
| `mockserver.llmEmbeddingMaxInputCharacters` | `MOCKSERVER_LLM_EMBEDDING_MAX_INPUT_CHARACTERS` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmEmbeddingMaxResponseValues` | `MOCKSERVER_LLM_EMBEDDING_MAX_RESPONSE_VALUES` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmExplainNarrationEnabled` | `MOCKSERVER_LLM_EXPLAIN_NARRATION_ENABLED` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmInferUsageEnabled` | `MOCKSERVER_LLM_INFER_USAGE_ENABLED` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmMetricsEnabled` | `MOCKSERVER_LLM_METRICS_ENABLED` | [Métricas de tokens y coste de LLM](#métricas-de-tokens-y-coste-de-llm) |
| `mockserver.llmModel` | `MOCKSERVER_LLM_MODEL` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmOptimisationMaxCalls` | `MOCKSERVER_LLM_OPTIMISATION_MAX_CALLS` | [Grabación y reproducción de fixtures LLM (VCR)](#grabación-y-reproducción-de-fixtures-llm-vcr) |
| `mockserver.llmProvider` | `MOCKSERVER_LLM_PROVIDER` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmRequestTimeoutMillis` | `MOCKSERVER_LLM_REQUEST_TIMEOUT_MILLIS` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmSemanticMatchingEnabled` | `MOCKSERVER_LLM_SEMANTIC_MATCHING_ENABLED` | [Backend LLM en tiempo de ejecución (opcional)](#backend-llm-en-tiempo-de-ejecución-opcional) |
| `mockserver.llmVcrStrict` | `MOCKSERVER_LLM_VCR_STRICT` | [Grabación y reproducción de fixtures LLM (VCR)](#grabación-y-reproducción-de-fixtures-llm-vcr) |
| `mockserver.loadGenerationEnabled` | `MOCKSERVER_LOAD_GENERATION_ENABLED` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxConcurrentScenarios` | `MOCKSERVER_LOAD_GENERATION_MAX_CONCURRENT_SCENARIOS` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxDurationMillis` | `MOCKSERVER_LOAD_GENERATION_MAX_DURATION_MILLIS` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxInFlightRequests` | `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxRate` | `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxRequestsPerSecond` | `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxStages` | `MOCKSERVER_LOAD_GENERATION_MAX_STAGES` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxSteps` | `MOCKSERVER_LOAD_GENERATION_MAX_STEPS` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMaxVirtualUsers` | `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadGenerationMetricLabels` | `MOCKSERVER_LOAD_GENERATION_METRIC_LABELS` | [Etiquetas de métricas de generación de carga](#etiquetas-de-métricas-de-generación-de-carga) |
| `mockserver.loadGenerationSuppressEventLog` | `MOCKSERVER_LOAD_GENERATION_SUPPRESS_EVENT_LOG` | [Generación de carga](#generación-de-carga) |
| `mockserver.loadScenarioInitializationJsonPath` | `MOCKSERVER_LOAD_SCENARIO_INITIALIZATION_JSON_PATH` | [Generación de carga](#generación-de-carga) |
| `mockserver.localBoundIP` | `MOCKSERVER_LOCAL_BOUND_IP` | [IP local de enlace para aceptar conexiones de socket](#ip-local-de-enlace-para-aceptar-conexiones-de-socket) |
| `mockserver.logLevel` | `MOCKSERVER_LOG_LEVEL` | [Nivel de registro](#nivel-de-registro) |
| `mockserver.logLevelOverrides` | `MOCKSERVER_LOG_LEVEL_OVERRIDES` | [Sustituciones del nivel de registro (por categoría)](#sustituciones-del-nivel-de-registro-por-categoría) |
| `mockserver.logRawNetworkTraffic` | `MOCKSERVER_LOG_RAW_NETWORK_TRAFFIC` | [Registrar el tráfico de red en bruto](#registrar-el-tráfico-de-red-en-bruto) |
| `mockserver.matchBinaryExpectationsWhenProxying` | `MOCKSERVER_MATCH_BINARY_EXPECTATIONS_WHEN_PROXYING` | [Comparar expectativas binarias al hacer proxy](#comparar-expectativas-binarias-al-hacer-proxy) |
| `mockserver.matchersFailFast` | `MOCKSERVER_MATCHERS_FAIL_FAST` | [Los comparadores de petición fallan rápido](#los-comparadores-de-petición-fallan-rápido) |
| `mockserver.matchExactCase` | `MOCKSERVER_MATCH_EXACT_CASE` | [Coincidir con mayúsculas y minúsculas exactas](#coincidir-con-mayúsculas-y-minúsculas-exactas) |
| `mockserver.matchNamespaceHeader` | `MOCKSERVER_MATCH_NAMESPACE_HEADER` | [Cabecera de petición que limita la coincidencia a un espacio de nombres (tenant)](#cabecera-de-petición-que-limita-la-coincidencia-a-un-espacio-de-nombres-tenant) |
| `mockserver.maxChunkSize` | `MOCKSERVER_MAX_CHUNK_SIZE` | [Tamaño máximo de fragmento de una petición HTTP](#tamaño-máximo-de-fragmento-de-una-petición-http) |
| `mockserver.maxEventLogSizeInBytes` | `MOCKSERVER_MAX_EVENT_LOG_SIZE_IN_BYTES` | [Tamaño máximo del registro de eventos en bytes](#tamaño-máximo-del-registro-de-eventos-en-bytes) |
| `mockserver.maxExpectations` | `MOCKSERVER_MAX_EXPECTATIONS` | [Máximo de expectativas que se guardan en memoria](#máximo-de-expectativas-que-se-guardan-en-memoria) |
| `mockserver.maxExpectationsSizeInBytes` | `MOCKSERVER_MAX_EXPECTATIONS_SIZE_IN_BYTES` | [Tamaño máximo de las expectativas en bytes](#tamaño-máximo-de-las-expectativas-en-bytes) |
| `mockserver.maxFutureTimeout` | `MOCKSERVER_MAX_FUTURE_TIMEOUT` | [Tiempo límite futuro máximo en milisegundos](#tiempo-límite-futuro-máximo-en-milisegundos) |
| `mockserver.maxFutureTimeoutInMillis` | `MOCKSERVER_MAX_FUTURE_TIMEOUT_IN_MILLIS` | [Tiempo límite futuro máximo en milisegundos](#tiempo-límite-futuro-máximo-en-milisegundos) |
| `mockserver.maxGrpcMessageSize` | `MOCKSERVER_MAX_GRPC_MESSAGE_SIZE` | [Tamaño máximo de mensaje gRPC](#tamaño-máximo-de-mensaje-grpc) |
| `mockserver.maxHeaderSize` | `MOCKSERVER_MAX_HEADER_SIZE` | [Tamaño máximo de las cabeceras de una petición HTTP](#tamaño-máximo-de-las-cabeceras-de-una-petición-http) |
| `mockserver.maximumNumberOfRequestToReturnInVerificationFailure` | `MOCKSERVER_MAXIMUM_NUMBER_OF_REQUESTS_TO_RETURN_IN_VERIFICATION_FAILURE` | [Número máximo de peticiones que se devuelven en un fallo de verificación](#número-máximo-de-peticiones-que-se-devuelven-en-un-fallo-de-verificación) |
| `mockserver.maxInboundConnections` | `MOCKSERVER_MAX_INBOUND_CONNECTIONS` | [Máximo de conexiones abiertas](#máximo-de-conexiones-abiertas) |
| `mockserver.maxInitialLineLength` | `MOCKSERVER_MAX_INITIAL_LINE_LENGTH` | [Longitud máxima de la línea inicial de una petición HTTP](#longitud-máxima-de-la-línea-inicial-de-una-petición-http) |
| `mockserver.maxLlmConversationBodySize` | `MOCKSERVER_MAX_LLM_CONVERSATION_BODY_SIZE` | [Tamaño máximo del cuerpo de una conversación LLM](#tamaño-máximo-del-cuerpo-de-una-conversación-llm) |
| `mockserver.maxLogEntries` | `MOCKSERVER_MAX_LOG_ENTRIES` | [Máximo de entradas de registro que se guardan en memoria](#máximo-de-entradas-de-registro-que-se-guardan-en-memoria) |
| `mockserver.maxLoggedBodyBytes` | `MOCKSERVER_MAX_LOGGED_BODY_BYTES` | [Máximo de bytes de cuerpo registrados por entrada](#máximo-de-bytes-de-cuerpo-registrados-por-entrada) |
| `mockserver.maxLoggedMatchFailures` | `MOCKSERVER_MAX_LOGGED_MATCH_FAILURES` | [Máximo de fallos de coincidencia registrados](#máximo-de-fallos-de-coincidencia-registrados) |
| `mockserver.maxOpenAiResponsesSizeInBytes` | `MOCKSERVER_MAX_OPEN_AI_RESPONSES_SIZE_IN_BYTES` | [Tamaño máximo del almacén de respuestas de OpenAI](#tamaño-máximo-del-almacén-de-respuestas-de-openai) |
| `mockserver.maxPendingDelayedResponses` | `MOCKSERVER_MAX_PENDING_DELAYED_RESPONSES` | [Máximo de respuestas retrasadas pendientes](#máximo-de-respuestas-retrasadas-pendientes) |
| `mockserver.maxQueuedTemplateActions` | `MOCKSERVER_MAX_QUEUED_TEMPLATE_ACTIONS` | [Máximo de acciones de plantilla en cola](#máximo-de-acciones-de-plantilla-en-cola) |
| `mockserver.maxRequestBodySize` | `MOCKSERVER_MAX_REQUEST_BODY_SIZE` | [Tamaño máximo del cuerpo de una petición entrante](#tamaño-máximo-del-cuerpo-de-una-petición-entrante) |
| `mockserver.maxResponseBodySize` | `MOCKSERVER_MAX_RESPONSE_BODY_SIZE` | [Tamaño máximo del cuerpo de respuesta ascendente](#tamaño-máximo-del-cuerpo-de-respuesta-ascendente) |
| `mockserver.maxSocketTimeout` | `MOCKSERVER_MAX_SOCKET_TIMEOUT` | [Tiempo límite máximo de socket en milisegundos](#tiempo-límite-máximo-de-socket-en-milisegundos) |
| `mockserver.maxSocketTimeoutInMillis` | `MOCKSERVER_MAX_SOCKET_TIMEOUT_IN_MILLIS` | [Tiempo límite máximo de socket en milisegundos](#tiempo-límite-máximo-de-socket-en-milisegundos) |
| `mockserver.maxStreamingCaptureBytes` | `MOCKSERVER_MAX_STREAMING_CAPTURE_BYTES` | [Captura máxima del cuerpo de una respuesta en streaming](#captura-máxima-del-cuerpo-de-una-respuesta-en-streaming) |
| `mockserver.maxSubjectAlternativeNames` | `MOCKSERVER_MAX_SUBJECT_ALTERNATIVE_NAMES` | [Máximo de subject alternative names dinámicos](#máximo-de-subject-alternative-names-dinámicos) |
| `mockserver.maxWebSocketExpectations` | `MOCKSERVER_MAX_WEB_SOCKET_EXPECTATIONS` | [Máximo de WebSockets para expectativas de callback de objeto](#máximo-de-websockets-para-expectativas-de-callback-de-objeto) |
| `mockserver.mcpEnabled` | `MOCKSERVER_MCP_ENABLED` | [Activar el endpoint MCP](#activar-el-endpoint-mcp) |
| `mockserver.memoryUsageCsvDirectory` | `MOCKSERVER_MEMORY_USAGE_CSV_DIRECTORY` | [Directorio de salida del uso de memoria de la JVM](#directorio-de-salida-del-uso-de-memoria-de-la-jvm) |
| `mockserver.metricsEnabled` | `MOCKSERVER_METRICS_ENABLED` | [Activar métricas](#activar-métricas) |
| `mockserver.metricsRequestDurationRouteLabels` | `MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS` | [Etiquetas del histograma de duración de peticiones por método](#etiquetas-del-histograma-de-duración-de-peticiones-por-método) |
| `mockserver.mustacheDisallowedText` | `MOCKSERVER_MUSTACHE_DISALLOWED_TEXT` | [Restringir el contenido permitido en plantillas mustache](#restringir-el-contenido-permitido-en-plantillas-mustache) |
| `mockserver.nioEventLoopThreadCount` | `MOCKSERVER_NIO_EVENT_LOOP_THREAD_COUNT` | [Número de hilos del bucle de eventos](#número-de-hilos-del-bucle-de-eventos) |
| `mockserver.noProxyHosts` | `MOCKSERVER_NO_PROXY_HOSTS` | [Hosts que omiten el proxy](#hosts-que-omiten-el-proxy) |
| `mockserver.openAPIContextPathPrefix` | `MOCKSERVER_OPENAPI_CONTEXT_PATH_PREFIX` | [Prefijo de la ruta de contexto de OpenAPI](#prefijo-de-la-ruta-de-contexto-de-openapi) |
| `mockserver.openAPIResponseValidation` | `MOCKSERVER_OPENAPI_RESPONSE_VALIDATION` | [Validación de respuestas OpenAPI](#validación-de-respuestas-openapi) |
| `mockserver.otelEndpoint` | `MOCKSERVER_OTEL_ENDPOINT` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelGenerateTraceId` | `MOCKSERVER_OTEL_GENERATE_TRACE_ID` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelMetricsEnabled` | `MOCKSERVER_OTEL_METRICS_ENABLED` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelMetricsExportIntervalSeconds` | `MOCKSERVER_OTEL_METRICS_EXPORT_INTERVAL_SECONDS` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelMetricsTemporality` | `MOCKSERVER_OTEL_METRICS_TEMPORALITY` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelPropagateTraceContext` | `MOCKSERVER_OTEL_PROPAGATE_TRACE_CONTEXT` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.otelTracesEnabled` | `MOCKSERVER_OTEL_TRACES_ENABLED` | [OpenTelemetry (métricas, spans de GenAI y contexto de traza)](#opentelemetry-métricas-spans-de-genai-y-contexto-de-traza) |
| `mockserver.outputMemoryUsageCsv` | `MOCKSERVER_OUTPUT_MEMORY_USAGE_CSV` | [Salida del uso de memoria de la JVM](#salida-del-uso-de-memoria-de-la-jvm) |
| `mockserver.perExpectationMetrics` | `MOCKSERVER_PER_EXPECTATION_METRICS` | [Contadores de coincidencias por expectativa](#contadores-de-coincidencias-por-expectativa) |
| `mockserver.perExpectationMetricsEnabled` | `MOCKSERVER_PER_EXPECTATION_METRICS_ENABLED` | [Contadores de coincidencias por expectativa](#contadores-de-coincidencias-por-expectativa) |
| `mockserver.persistedExpectationsPath` | `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` | [Ruta del archivo de expectativas persistidas](#ruta-del-archivo-de-expectativas-persistidas) |
| `mockserver.persistedRecordedExpectationsPath` | `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` | [Ruta del archivo de expectativas grabadas persistidas](#ruta-del-archivo-de-expectativas-grabadas-persistidas) |
| `mockserver.persistedRecordedRequestsPath` | `MOCKSERVER_PERSISTED_RECORDED_REQUESTS_PATH` | [Ruta del archivo de peticiones grabadas persistidas](#ruta-del-archivo-de-peticiones-grabadas-persistidas) |
| `mockserver.persistExpectations` | `MOCKSERVER_PERSIST_EXPECTATIONS` | [Persistir las expectativas como JSON](#persistir-las-expectativas-como-json) |
| `mockserver.persistRecordedExpectations` | `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS` | [Persistir las expectativas grabadas como JSON](#persistir-las-expectativas-grabadas-como-json) |
| `mockserver.persistRecordedRequestsToDisk` | `MOCKSERVER_PERSIST_RECORDED_REQUESTS_TO_DISK` | [Persistir las peticiones grabadas en disco (NDJSON)](#persistir-las-peticiones-grabadas-en-disco-ndjson) |
| `mockserver.preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | [Fallos del ciclo de vida de la conexión y simulación de expulsión](#fallos-del-ciclo-de-vida-de-la-conexión-y-simulación-de-expulsión) |
| `mockserver.preventCertificateDynamicUpdate` | `MOCKSERVER_PREVENT_CERTIFICATE_DYNAMIC_UPDATE` | [Impedir la actualización dinámica del X.509 de entrada](#impedir-la-actualización-dinámica-del-x509-de-entrada) |
| `mockserver.privateKeyPath` | `MOCKSERVER_TLS_PRIVATE_KEY_PATH` | [Clave privada de entrada fija](#clave-privada-de-entrada-fija) |
| `mockserver.proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | [Inicializar TLS de forma proactiva durante el arranque](#inicializar-tls-de-forma-proactiva-durante-el-arranque) |
| `mockserver.prometheusRemoteWriteBasicAuthPassword` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_PASSWORD` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteBasicAuthUsername` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BASIC_AUTH_USERNAME` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteBearerToken` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_BEARER_TOKEN` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteEnabled` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_ENABLED` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteHeaders` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_HEADERS` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteIntervalSeconds` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_INTERVAL_SECONDS` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteProtocolVersion` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_PROTOCOL_VERSION` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.prometheusRemoteWriteUrl` | `MOCKSERVER_PROMETHEUS_REMOTE_WRITE_URL` | [Prometheus remote write (envío de métricas)](#prometheus-remote-write-envío-de-métricas) |
| `mockserver.propertyFile` | `MOCKSERVER_PROPERTY_FILE` | [En un archivo de propiedades](#en-un-archivo-de-propiedades) |
| `mockserver.proxyAuthenticationPassword` | `MOCKSERVER_PROXY_AUTHENTICATION_PASSWORD` | [Contraseña requerida para la autenticación de proxy hacia mock-server](#contraseña-requerida-para-la-autenticación-de-proxy-hacia-mock-server) |
| `mockserver.proxyAuthenticationRealm` | `MOCKSERVER_PROXY_SERVER_REALM` | [Realm de la autenticación de proxy hacia mock-server](#realm-de-la-autenticación-de-proxy-hacia-mock-server) |
| `mockserver.proxyAuthenticationUsername` | `MOCKSERVER_PROXY_AUTHENTICATION_USERNAME` | [Usuario requerido para la autenticación de proxy hacia mock-server](#usuario-requerido-para-la-autenticación-de-proxy-hacia-mock-server) |
| `mockserver.proxyPass` | `MOCKSERVER_PROXY_PASS` | [Asignaciones de ProxyPass](#asignaciones-de-proxypass) |
| `mockserver.proxyProtocolTrustedSources` | `MOCKSERVER_PROXY_PROTOCOL_TRUSTED_SOURCES` | [Orígenes de confianza del protocolo PROXY](#orígenes-de-confianza-del-protocolo-proxy) |
| `mockserver.proxyRemoteHost` | `MOCKSERVER_PROXY_REMOTE_HOST` | [Host remoto del proxy](#host-remoto-del-proxy) |
| `mockserver.proxyRemotePort` | `MOCKSERVER_PROXY_REMOTE_PORT` | [Puerto remoto del proxy](#puerto-remoto-del-proxy) |
| `mockserver.proxySetup` | `MOCKSERVER_PROXY_SETUP` | [Configuración del proxy: generar una CA segura única](#configuración-del-proxy-generar-una-ca-segura-única) |
| `mockserver.proxySetupLogging` | `MOCKSERVER_PROXY_SETUP_LOGGING` | [Registro de la configuración del proxy: imprimir un bloque para copiar y pegar al arrancar](#registro-de-la-configuración-del-proxy-imprimir-un-bloque-para-copiar-y-pegar-al-arrancar) |
| `mockserver.rateLimitMaxNamedQuotas` | `MOCKSERVER_RATE_LIMIT_MAX_NAMED_QUOTAS` | [Máximo de cuotas con nombre de limitación de tasa](#máximo-de-cuotas-con-nombre-de-limitación-de-tasa) |
| `mockserver.recordClientClosedStreamsComplete` | `MOCKSERVER_RECORD_CLIENT_CLOSED_STREAMS_COMPLETE` | [Grabar como completos los streams que cierra el cliente](#grabar-como-completos-los-streams-que-cierra-el-cliente) |
| `mockserver.recordOpenStreamsOnStop` | `MOCKSERVER_RECORD_OPEN_STREAMS_ON_STOP` | [Grabar los streams abiertos al parar](#grabar-los-streams-abiertos-al-parar) |
| `mockserver.recordTruncatedStreamTiming` | `MOCKSERVER_RECORD_TRUNCATED_STREAM_TIMING` | [Grabar el tiempo de los streams truncados](#grabar-el-tiempo-de-los-streams-truncados) |
| `mockserver.recordedBodyFilesDirectory` | `MOCKSERVER_RECORDED_BODY_FILES_DIRECTORY` | [Directorio de archivos de cuerpos grabados](#directorio-de-archivos-de-cuerpos-grabados) |
| `mockserver.redactSecretsInLog` | `MOCKSERVER_REDACT_SECRETS_IN_LOG` | [Censurar secretos en el registro de eventos y el panel](#censurar-secretos-en-el-registro-de-eventos-y-el-panel) |
| `mockserver.redactSecretsInRecordedExpectations` | `MOCKSERVER_REDACT_SECRETS_IN_RECORDED_EXPECTATIONS` | [Censurar secretos en las expectativas grabadas](#censurar-secretos-en-las-expectativas-grabadas) |
| `mockserver.regexMatchingTimeoutMillis` | `MOCKSERVER_REGEX_MATCHING_TIMEOUT_MILLIS` | [Tiempo límite de coincidencia de regex](#tiempo-límite-de-coincidencia-de-regex) |
| `mockserver.reportedVersion` | `MOCKSERVER_REPORTED_VERSION` | [Versión informada](#versión-informada) |
| `mockserver.responseWriteStallTimeoutMillis` | `MOCKSERVER_RESPONSE_WRITE_STALL_TIMEOUT_MILLIS` | [Tiempo límite de bloqueo de escritura de respuesta](#tiempo-límite-de-bloqueo-de-escritura-de-respuesta) |
| `mockserver.ringBufferSize` | `MOCKSERVER_RING_BUFFER_SIZE` | [Tamaño del búfer circular de eventos de registro](#tamaño-del-búfer-circular-de-eventos-de-registro) |
| `mockserver.serverPort` | `MOCKSERVER_SERVER_PORT` | [Puerto del servidor](#puerto-del-servidor) |
| `mockserver.sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | [Veredictos de SLO](#veredictos-de-slo) |
| `mockserver.sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | [Veredictos de SLO](#veredictos-de-slo) |
| `mockserver.sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | [Veredictos de SLO](#veredictos-de-slo) |
| `mockserver.slowRequestThresholdMillis` | `MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS` | [Umbral de petición lenta](#umbral-de-petición-lenta) |
| `mockserver.soBacklog` | `MOCKSERVER_SO_BACKLOG` | [Profundidad de la cola de aceptación TCP (SO_BACKLOG)](#profundidad-de-la-cola-de-aceptación-tcp-so_backlog) |
| `mockserver.socketConnectionTimeout` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT` | [Tiempo límite máximo de conexión de socket en milisegundos](#tiempo-límite-máximo-de-conexión-de-socket-en-milisegundos) |
| `mockserver.socketConnectionTimeoutInMillis` | `MOCKSERVER_SOCKET_CONNECTION_TIMEOUT_IN_MILLIS` | [Tiempo límite máximo de conexión de socket en milisegundos](#tiempo-límite-máximo-de-conexión-de-socket-en-milisegundos) |
| `mockserver.sslCertificateDomainName` | `MOCKSERVER_SSL_CERTIFICATE_DOMAIN_NAME` | [Nombre de dominio del X.509 de entrada](#nombre-de-dominio-del-x509-de-entrada) |
| `mockserver.sslCertificateLeafValidityInDays` | `MOCKSERVER_SSL_CERTIFICATE_LEAF_VALIDITY_IN_DAYS` | [Validez del certificado X.509 de entrada (días)](#validez-del-certificado-x509-de-entrada-días) |
| `mockserver.sslSubjectAlternativeNameDomains` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_DOMAINS` | [Dominios de los subject alternative names del X.509 de entrada](#dominios-de-los-subject-alternative-names-del-x509-de-entrada) |
| `mockserver.sslSubjectAlternativeNameIps` | `MOCKSERVER_SSL_SUBJECT_ALTERNATIVE_NAME_IPS` | [IP de los subject alternative names del X.509 de entrada](#ip-de-los-subject-alternative-names-del-x509-de-entrada) |
| `mockserver.startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | [Calentamiento al arrancar](#calentamiento-al-arrancar) |
| `mockserver.stateBackend` | `MOCKSERVER_STATE_BACKEND` | [Backend de estado](#backend-de-estado) |
| `mockserver.staticFilesDirectory` | `MOCKSERVER_STATIC_FILES_DIRECTORY` | [Directorio de archivos estáticos](#directorio-de-archivos-estáticos) |
| `mockserver.stopDrainMillis` | `MOCKSERVER_STOP_DRAIN_MILLIS` | [Drenado de conexiones en el apagado ordenado](#drenado-de-conexiones-en-el-apagado-ordenado) |
| `mockserver.streamIdleTimeoutSeconds` | `MOCKSERVER_STREAM_IDLE_TIMEOUT_SECONDS` | [Tiempo límite de inactividad de una respuesta en streaming](#tiempo-límite-de-inactividad-de-una-respuesta-en-streaming) |
| `mockserver.streamingResponsesEnabled` | `MOCKSERVER_STREAMING_RESPONSES_ENABLED` | [Respuestas en streaming activadas](#respuestas-en-streaming-activadas) |
| `mockserver.templateFailureAsServerError` | `MOCKSERVER_TEMPLATE_FAILURE_AS_SERVER_ERROR` | [Responder con un 500 a una plantilla fallida](#responder-con-un-500-a-una-plantilla-fallida) |
| `mockserver.templateFakerSeed` | `MOCKSERVER_TEMPLATE_FAKER_SEED` | [Semilla de faker de plantillas](#semilla-de-faker-de-plantillas) |
| `mockserver.templateSystemValueAllowList` | `MOCKSERVER_TEMPLATE_SYSTEM_VALUE_ALLOW_LIST` | [Lista de valores del sistema permitidos en plantillas](#lista-de-valores-del-sistema-permitidos-en-plantillas) |
| `mockserver.templatizeRecordedValues` | `MOCKSERVER_TEMPLATIZE_RECORDED_VALUES` | [Convertir en plantilla los valores grabados](#convertir-en-plantilla-los-valores-grabados) |
| `mockserver.tlsAllowInsecureProtocols` | `MOCKSERVER_TLS_ALLOW_INSECURE_PROTOCOLS` | [Permitir protocolos TLS inseguros](#permitir-protocolos-tls-inseguros) |
| `mockserver.tlsMutualAuthenticationAllowBundledCa` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_ALLOW_BUNDLED_CA` | [Permitir que mTLS de entrada confíe en la CA incluida (inseguro)](#permitir-que-mtls-de-entrada-confíe-en-la-ca-incluida-inseguro) |
| `mockserver.tlsMutualAuthenticationCertificateChain` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_CERTIFICATE_CHAIN` | [Cadena de certificados X.509 de autenticación de cliente mTLS de entrada fija (para confiar en certificados X.509 de cliente)](#cadena-de-certificados-x509-de-autenticación-de-cliente-mtls-de-entrada-fija-para-confiar-en-certificados-x509-de-cliente) |
| `mockserver.tlsMutualAuthenticationRequired` | `MOCKSERVER_TLS_MUTUAL_AUTHENTICATION_REQUIRED` | [Exigir autenticación de cliente mTLS de entrada](#exigir-autenticación-de-cliente-mtls-de-entrada) |
| `mockserver.tlsProtocols` | `MOCKSERVER_TLS_PROTOCOLS` | [Versiones del protocolo TLS](#versiones-del-protocolo-tls) |
| `mockserver.transparentProxyEbpf` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF` | [Resolución del destino original del proxy transparente mediante eBPF](#resolución-del-destino-original-del-proxy-transparente-mediante-ebpf) |
| `mockserver.transparentProxyEbpfMapPath` | `MOCKSERVER_TRANSPARENT_PROXY_EBPF_MAP_PATH` | [Ruta del mapa eBPF del proxy transparente](#ruta-del-mapa-ebpf-del-proxy-transparente) |
| `mockserver.transparentProxyEnabled` | `MOCKSERVER_TRANSPARENT_PROXY_ENABLED` | [Proxy transparente activado](#proxy-transparente-activado) |
| `mockserver.transparentProxyTproxy` | `MOCKSERVER_TRANSPARENT_PROXY_TPROXY` | [Modo TPROXY del proxy transparente](#modo-tproxy-del-proxy-transparente) |
| `mockserver.useNativeTransport` | `MOCKSERVER_USE_NATIVE_TRANSPORT` | [Usar transporte nativo (Epoll)](#usar-transporte-nativo-epoll) |
| `mockserver.useSemicolonAsQueryParameterSeparator` | `MOCKSERVER_USE_SEMICOLON_AS_QUERY_PARAMETER_SEPARATOR` | [Tratar el punto y coma como separador de parámetros de consulta](#tratar-el-punto-y-coma-como-separador-de-parámetros-de-consulta) |
| `mockserver.validateProxyEnforce` | `MOCKSERVER_VALIDATE_PROXY_ENFORCE` | [Forzar el proxy de validación](#forzar-el-proxy-de-validación) |
| `mockserver.validateProxyOpenAPISpec` | `MOCKSERVER_VALIDATE_PROXY_OPENAPI_SPEC` | [Especificación OpenAPI del proxy de validación](#especificación-openapi-del-proxy-de-validación) |
| `mockserver.validateRequestsAgainstOpenApiSpec` | `MOCKSERVER_VALIDATE_REQUESTS_AGAINST_OPENAPI_SPEC` | [Validar las peticiones contra la especificación OpenAPI](#validar-las-peticiones-contra-la-especificación-openapi) |
| `mockserver.velocityDisallowClassLoading` | `MOCKSERVER_VELOCITY_DISALLOW_CLASS_LOADING` | [Desactivar la carga de clases en plantillas velocity](#desactivar-la-carga-de-clases-en-plantillas-velocity) |
| `mockserver.velocityDisallowedText` | `MOCKSERVER_VELOCITY_DISALLOWED_TEXT` | [Restringir el contenido permitido en plantillas velocity](#restringir-el-contenido-permitido-en-plantillas-velocity) |
| `mockserver.velocityTemplateExecutionTimeout` | `MOCKSERVER_VELOCITY_TEMPLATE_EXECUTION_TIMEOUT` | [Tiempo límite de ejecución de plantillas Velocity](#tiempo-límite-de-ejecución-de-plantillas-velocity) |
| `mockserver.wasmEnabled` | `MOCKSERVER_WASM_ENABLED` | [Activar la coincidencia de cuerpos con WASM](#activar-la-coincidencia-de-cuerpos-con-wasm) |
| `mockserver.wasmExecutionTimeoutMillis` | `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS` | [Tiempo límite de ejecución de WASM](#tiempo-límite-de-ejecución-de-wasm) |
| `mockserver.wasmMaxMemoryPages` | `MOCKSERVER_WASM_MAX_MEMORY_PAGES` | [Páginas máximas de memoria de WASM](#páginas-máximas-de-memoria-de-wasm) |
| `mockserver.watchInitializationJson` | `MOCKSERVER_WATCH_INITIALIZATION_JSON` | [Vigilar los archivos de inicialización de expectativas](#vigilar-los-archivos-de-inicialización-de-expectativas) |
| `mockserver.watchInitializationJsonPollPeriodMillis` | `MOCKSERVER_WATCH_INITIALIZATION_JSON_POLL_PERIOD_MILLIS` | [Periodo de sondeo de los archivos de inicialización de expectativas](#periodo-de-sondeo-de-los-archivos-de-inicialización-de-expectativas) |
| `mockserver.webSocketClientEventLoopThreadCount` | `MOCKSERVER_WEB_SOCKET_CLIENT_EVENT_LOOP_THREAD_COUNT` | [Número de hilos del bucle de eventos del cliente WebSocket](#número-de-hilos-del-bucle-de-eventos-del-cliente-websocket) |
| `mockserver.webSocketProxyIdleTimeoutSeconds` | `MOCKSERVER_WEB_SOCKET_PROXY_IDLE_TIMEOUT_SECONDS` | [Tiempo de inactividad de un WebSocket con proxy](#tiempo-de-inactividad-de-un-websocket-con-proxy) |
| `mockserver.webSocketProxyMaxRecordedFrames` | `MOCKSERVER_WEB_SOCKET_PROXY_MAX_RECORDED_FRAMES` | [Máximo de tramas registradas por WebSocket con proxy](#máximo-de-tramas-registradas-por-websocket-con-proxy) |
| `mockserver.x509CertificatePath` | `MOCKSERVER_TLS_X509_CERTIFICATE_PATH` | [Cadena de certificados X.509 de entrada fija](#cadena-de-certificados-x509-de-entrada-fija) |
| `mockserver.xpathMatchingTimeoutMillis` | `MOCKSERVER_XPATH_MATCHING_TIMEOUT_MILLIS` | [Tiempo límite de coincidencia de XPath](#tiempo-límite-de-coincidencia-de-xpath) |
