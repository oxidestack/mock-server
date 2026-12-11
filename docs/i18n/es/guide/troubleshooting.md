# Solución de problemas

<!-- languages:begin -->
[English](../../../guide/troubleshooting.md) · [Русский](../../ru/guide/troubleshooting.md) · [中文](../../zh/guide/troubleshooting.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/troubleshooting.md: a46feeb320bd -->

Algo va mal y todavía no sabe qué página lo explica. Encuentre el síntoma, dé el primer paso que indica y siga el
enlace para la solución. Los ejemplos usan el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md): una
expectativa para `GET /inventory/42` en un servidor en `localhost:1080`.

## Encuentre el síntoma

| Síntoma | Primer paso |
| --- | --- |
| [Una petición recibe 404](#una-petición-recibe-404) | lea la cabecera `x-mockserver-closest-match-hint` de la respuesta |
| [Respondió la expectativa equivocada](#respondió-la-expectativa-equivocada) | busque la entrada `EXPECTATION_MATCHED` en el registro |
| [Un reenvío recibe 502](#un-reenvío-recibe-502) | lea el cuerpo del `502` |
| [Falla un handshake TLS](#falla-un-handshake-tls) | lea la línea `WARN` del servidor sobre el handshake |
| [El panel está vacío](#el-panel-está-vacío) | recupere el registro por la API desde el mismo host y puerto |
| [Falla una verificación](#falla-una-verificación) | lea el `verification summary:` al final del fallo |
| [Un mock de LLM responde con la forma equivocada](#un-mock-de-llm-responde-con-la-forma-equivocada) | compruebe el `provider` y el `completion.streaming` de la expectativa |
| [El servidor o el contenedor no arranca](#el-servidor-o-el-contenedor-no-arranca) | `docker logs <container>`, o la última línea del servidor |
| [Un ajuste parece ignorarse](#un-ajuste-parece-ignorarse) | busque `unrecognised` en el registro de arranque |
| [Falla una plantilla](#falla-una-plantilla) | lea el cuerpo del `500` con `x-mockserver-template-error: true` |
| [Una especificación OpenAPI no se carga](#una-especificación-openapi-no-se-carga) | lea el cuerpo de la respuesta, o el `WARN` que lista sus problemas |
| [Falla la comprobación de salud](#falla-la-comprobación-de-salud) | compare el puerto que usa la comprobación con el del servidor |
| [La memoria no deja de crecer](#la-memoria-no-deja-de-crecer) | compare la memoria residente con `maxLogEntries` |
| [`/mockserver/dashboard` responde 404](#mockserverdashboard-responde-404) | compruebe cómo se compiló el binario |
| [Falla un callback de clase](#falla-un-callback-de-clase) | busque las líneas del plugin en stderr |
| [Un reenvío responde 508](#un-reenvío-responde-508-loop-detected) | compruebe el host y el puerto del reenvío |
| [Las pruebas Java no pueden arrancar el servidor](#las-pruebas-java-no-pueden-arrancar-el-servidor) | lea la excepción del launcher |

## Una petición recibe 404

Un `404` significa que ninguna expectativa activa coincidió. Tres herramientas dicen por qué:

- **La propia respuesta.** Salvo que [`closestMatchHintEnabled`](configuration.md) esté desactivado, lleva
  `x-mockserver-closest-match-hint`, que nombra la expectativa más cercana y el primer campo que difirió.
- **`PUT /mockserver/debugMismatch`** compara una petición con cada expectativa activa e indica, para cada una, qué
  campos coincidieron.
- **`PUT /mockserver/explainUnmatched`** ordena las expectativas más cercanas para las peticiones sin coincidencia que
  ya están en el registro y, con `"suggestFixes": true`, propone el cambio más pequeño que haría coincidir una; el
  panel puede previsualizarlo y aplicarlo.

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "inventory-42", "httpRequest":
{"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body":
"{\"sku\":\"42\",\"inStock\":7}"}}'
-->

```bash status=404
curl -s -o /dev/null -D - http://localhost:1080/inventory/41 | grep -i closest-match-hint
```

```text
x-mockserver-closest-match-hint: expectation inventory-42: path did not match (  string or regex match failed expected:     /inventory/42    found:     /inventory/41 )
```

[Solución de problemas de coincidencia](troubleshooting-matching.md) tiene la lista completa de comprobaciones: si la
expectativa sigue activa, si la petición llegó, y las trampas habituales (una barra final, un metacarácter de
expresión regular en una ruta).

**Un 404 sin cabecera de pista** puede significar que una expectativa sí coincidió pero su acción falló al construir la
respuesta: un callback de clase que ningún plugin proporciona, o una plantilla que falla mientras
[`templateFailureAsServerError`](configuration.md) está desactivado. El fallo toma el camino de la no coincidencia, así
que la respuesta es un `404` a secas, y el único rastro es una entrada del registro que contiene `Exception:` (y
`transforming template` en el caso de una plantilla):

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS' | grep -c 'Exception:' || true
```

## Respondió la expectativa equivocada

Cuando coinciden varias expectativas, decide la prioridad y después el orden en que se crearon
([Orden de coincidencia](creating-expectations.md)). La entrada `EXPECTATION_MATCHED` del registro nombra la que
ganó; pida entradas estructuradas para ver el `type` de cada una:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=LOGS&format=LOG_ENTRIES'
```

En el registro en texto plano, busque `matched expectation`. Compare el `priority` de esa expectativa y su lugar en
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` con la que pretendía ([Depuración](debugging.md)).

## Un reenvío recibe 502

Un reenvío o una petición proxificada cuyo upstream falla recibe `502 Bad Gateway`, y el cuerpo dice por qué:

| El cuerpo empieza | Qué falló |
| --- | --- |
| `upstream host name could not be resolved`, `upstream refused the connection`, `connection to the upstream timed out`, `upstream address could not be reached`, `upstream proxy set by forwardHttpProxy could not be reached`, `upstream closed the pooled keep-alive connection` | la conexión; [Por qué falló un reenvío](debugging.md) dice qué cambiar en cada caso |
| un mensaje sobre quedarse sin puertos locales o sin archivos abiertos | normalmente un reenvío que apunta de vuelta al propio servidor ([`forwardLoopMaxHops`](configuration.md)) |
| `connection to the upstream could not be set up` | la propia configuración del servidor, como un [`forwardProxyPrivateKey`](configuration.md) que no es PEM válido |
| `TLS with the upstream failed` | el certificado o el TLS del upstream ([grupo de certificados de confianza salientes](configuration.md)) |
| `HTTP/2 error from the upstream` | el HTTP/2 del upstream |
| `response from the upstream could not be decoded` | la respuesta del upstream |

Un cuerpo vacío es un fallo que el servidor no supo clasificar: ponga [`logLevel`](configuration.md) en `TRACE` para
verlo. Si el upstream es lento en lugar de fallar, lea el `timing` de la petición y la respuesta registradas
([Tiempos del reenvío de peticiones](debugging.md), [Latencia de red](network-latency.md)).

## Falla un handshake TLS

El servidor registra el handshake fallido de un cliente en `WARN`, una vez por dirección de cliente (después en
`DEBUG`), con el motivo y su causa probable, como un cliente que no confía en la autoridad de certificación del
servidor. Ponga `logLevel` en `DEBUG` para ver todos. [HTTPS y TLS](tls.md) tiene la tabla de causas: una CA sin
confianza, un almacén de confianza vacío en una imagen de cliente mínima, una incompatibilidad de protocolo, un
certificado caducado, un problema de cadena mTLS, `426 Upgrade Required`.

## El panel está vacío

El panel lee el mismo registro y las mismas expectativas que la API. Pregunte a la API, en el host y el puerto al que
apunta el panel:

```bash
curl -s -X PUT 'http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS'
```

- **La API tampoco devuelve nada:** el servidor se reinició o se borró ([Borrado y reinicio](clearing-and-resetting.md)),
  o [`maxLogEntries`](configuration.md) es tan bajo que se expulsaron entradas.
- **La API devuelve datos:** el panel apunta a otro servidor, o un filtro suyo lo oculta todo
  ([Panel](dashboard.md)).
- **`/mockserver/dashboard` da 404:** vea [más abajo](#mockserverdashboard-responde-404).

## Falla una verificación

Una verificación fallida termina con un `verification summary:` que muestra las peticiones registradas más cercanas y
cada campo que difirió ([`detailedVerificationFailures`](configuration.md)). Primero asegúrese de que la petición
llegó al servidor, con `PUT /mockserver/retrieve?type=REQUESTS`. Si se expulsaron entradas, una verificación con
límite superior falla a propósito y lo dice
([`failVerificationOnEvictedLog`](configuration.md)).
[Verificación](verification.md) cubre la API.

## Un mock de LLM responde con la forma equivocada

La forma viene de la expectativa, no de la petición: `httpLlmResponse.provider` elige el formato de la API y
`completion.streaming` elige entre un cuerpo JSON y eventos enviados por el servidor (server-sent events).

- Sin `provider`, la respuesta es `400` con `{"error":"unsupported LLM provider: null", ...}`: añádalo.
- Con un `provider` equivocado, el cuerpo tiene los nombres de campo y la envoltura de otra API.
- Con un `completion.streaming` equivocado, un cliente que espera eventos recibe un cuerpo JSON, o al revés.

[Simulación de respuestas LLM](llm-response-mocking.md) lista los proveedores y cómo el streaming cambia la respuesta.

## El servidor o el contenedor no arranca

La imagen se construye `FROM scratch`: dentro no hay shell ni `curl`, y `docker exec -it <container> sh` no funciona.
Empiece por el registro:

```bash nocheck
docker logs inventory-mock
```

- **El puerto del host está ocupado.** Docker se niega a iniciar el contenedor y lo dice él mismo; `docker logs` está
  vacío. Un servidor iniciado sin la asignación de puertos de Docker registra
  `Exception while binding MockServer to port <port>` con `Address already in use` y se detiene; encuentre el otro
  proceso con `lsof -nP -iTCP:<port> -sTCP:LISTEN`.
- **Falta un archivo de certificado o de clave** en el contenedor: compruebe los volúmenes montados.
- **No se dio ningún puerto.** `mock-server run` necesita `-p`, `MOCKSERVER_SERVER_PORT`, `mockserver.serverPort` o el
  archivo de propiedades; la imagen define `SERVER_PORT=1080`.
- **No se puede leer un archivo de propiedades indicado.** Un archivo indicado con `mockserver.propertyFile` o
  `MOCKSERVER_PROPERTY_FILE` se informa al arrancar; el `mockserver.properties` por defecto se lee solo si existe.
- **DNS o HTTP/3 están activados y su puerto UDP está ocupado.** El servidor se detiene con una línea que nombra el
  puerto y las soluciones ([puerto DNS](configuration.md)).

## Un ajuste parece ignorarse

Una propiedad `mockserver.*` o una variable `MOCKSERVER_*` desconocida se ignora, con un `WARN` al arrancar:

```text
WARN mock_server::server: unrecognised MockServer configuration environment variable [MOCKSERVER_METRICS_ENABLE] - it is not a known configuration property and will be ignored (did you mean MOCKSERVER_METRICS_ENABLED?)
```

Compruebe su forma (propiedad del sistema, variable de entorno o clave de archivo) en [Configuración](configuration.md),
y vea lo que el servidor usa realmente con `GET /mockserver/config` o `mock-server --print-config`
([Ver lo que usa el servidor](configuration.md)). Las opciones de JVM (`-Xmx`, `JAVA_TOOL_OPTIONS`) tienen su propia
advertencia, `JVM-only settings have no effect in mock-server: [...]`: la memoria queda acotada por el límite del
contenedor y por [`maxLogEntries`](configuration.md).

## Falla una plantilla

Una plantilla fallida responde `500` con `x-mockserver-template-error: true` y el error como cuerpo en texto plano, con
la línea y la columna cuando el motor las da; el registro lo contiene como `Exception: ... transforming template`.
Con [`templateFailureAsServerError`](configuration.md) desactivado, la respuesta es en cambio un `404` a secas
([arriba](#una-petición-recibe-404)). Compruebe qué motor usa la expectativa, Velocity o Mustache, y su sintaxis.
Las plantillas JavaScript fallan, porque el servidor no tiene motor JavaScript. [Plantillas de
respuesta](response-templates.md) cubre ambos motores.

## Una especificación OpenAPI no se carga

Una especificación que no se puede leer en absoluto (YAML o JSON que no se analiza, una ruta o URL a la que no se
llega) se rechaza, y los mensajes del analizador son el cuerpo de la respuesta. Una que se carga con problemas (falta un
campo obligatorio, un `$ref` que no se resuelve) crea igualmente sus expectativas y registra un `WARN`
(`loaded OpenAPI spec with problems that may stop parts of it working as expected`) que los lista.
[OpenAPI](openapi.md) explica cómo las especificaciones se convierten en expectativas.

## Falla la comprobación de salud

`mock-server healthcheck` envía `PUT /mockserver/status` a `localhost` en el primer puerto de
`MOCKSERVER_SERVER_PORT`, o si no de `SERVER_PORT`, o si no 1080. Un servidor que escucha en otro puerto la hace fallar:
defina `SERVER_PORT` o `MOCKSERVER_SERVER_PORT` con el puerto del servidor. [Instalación](installation.md) muestra la
comprobación en Compose, Kubernetes y ECS.

## La memoria no deja de crecer

La memoria residente crece unos 4,6 KiB por cada entrada de registro conservada hasta alcanzar
[`maxLogEntries`](configuration.md); reduzca
`MOCKSERVER_MAX_LOG_ENTRIES` ([Operaciones](operations.md), [Guía de ajuste de memoria](configuration.md)).

## `/mockserver/dashboard` responde 404

El binario se compiló sin el panel. `make dashboard` (Node 22 y el submódulo `upstream/mockserver`) lo construye en
`dashboard/`, y la siguiente compilación lo integra; la imagen lo construye en una etapa propia.

## Falla un callback de clase

El servidor no carga clases Java: el nombre de un callback de clase se busca entre los
[plugins de callback](../../../callback-plugins.md) de [`callbackPlugins`](configuration.md), registrados en el
proceso, nativos o WASM. La imagen no puede cargar plugins nativos, y un `.jar` en un directorio de plugins se nombra
en stderr y no se carga. Una [`initializationClass`](configuration.md) se encuentra del mismo modo.

## Un reenvío responde 508 Loop Detected

Un reenvío cuyo host y puerto llevan de vuelta al servidor, donde la petición vuelve a coincidir con el mismo reenvío,
se detiene tras [`forwardLoopMaxHops`](configuration.md) saltos (10 por defecto) con `508` y un cuerpo que dice por
qué:

```text
MockServer did not forward this request because it has already forwarded it 10 times, so the forward's target leads back to this MockServer, where the request matched a forward again: check the forward's host and port, or raise forwardLoopMaxHops if the repeated forwarding is intended
```

Apunte el reenvío al upstream real, o a una ruta que responda otra expectativa.

## Las pruebas Java no pueden arrancar el servidor

Con el [launcher de Java](../../../java-launcher.md), `ClientAndServer` y las integraciones de JUnit y Spring arrancan
el servidor como un proceso.

- **No se encuentra el binario.** La excepción nombra los tres lugares donde se buscó: la propiedad del sistema
  `mockServer.binary`, `MOCK_SERVER_BINARY` y `mock-server` en el `PATH`.
- **En su lugar arranca un servidor dentro de la JVM.** Un jar `mockserver-netty-no-dependencies` incluye su propio
  `ClientAndServer`: use el módulo sin empaquetar y excluya `mockserver-netty`.
- **Un servidor sobrevive a su JVM.** Una JVM terminada con `SIGKILL` no ejecuta ningún shutdown hook, así que el
  proceso que inició sigue ahí: deténgalo usted mismo.
- **`UnsupportedOperationException: in-JVM: ...`** El método lee los internos de un servidor en la misma JVM
  (`registerListener`, `setLogEventListener`, `getScheduler`, …), que un proceso no tiene.
- **Testcontainers rechaza la imagen.** Declárela sustituta:
  `DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1").asCompatibleSubstituteFor("mockserver/mockserver")`.

## Sigue sin funcionar

- El comportamiento que cambió al pasar un conjunto de pruebas a este servidor se trata en
  [Migrar desde MockServer](migrating.md) y en [`docs/divergences.md`](../../../divergences.md); el que no figura allí
  es un error.
- [Depuración](debugging.md) muestra cómo leer expectativas, peticiones, registros y métricas;
  [Solución de problemas de coincidencia](troubleshooting-matching.md) analiza a fondo las discrepancias;
  [Depuración con IA](ai-debugging.md) lo hace mediante las herramientas MCP.
- Las preguntas van a [DeepWiki](https://deepwiki.com/oxidestack/mock-server), que responde a partir del código y la
  documentación (donde discrepan, la documentación tiene razón), y luego a
  [Discussions](https://github.com/oxidestack/mock-server/discussions); los errores, a
  [issues](https://github.com/oxidestack/mock-server/issues), con la petición y la respuesta que obtuvo.
