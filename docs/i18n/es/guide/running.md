# Ejecutar el servidor

<!-- languages:begin -->
[English](../../../guide/running.md) · [Русский](../../ru/guide/running.md) · [中文](../../zh/guide/running.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/running.md: 5727817d320e -->

mock-server es un único ejecutable que sirve todo en un puerto, `1080` salvo que elijas otro: las peticiones que
simula o proxifica, y la API REST bajo `/mockserver/` con la que las pruebas lo controlan. Esta página muestra cada forma de
arrancarlo, desde un contenedor en tu portátil hasta un servidor que una prueba Java arranca por sí misma, y termina con la
línea de comandos completa.

```mermaid
flowchart TD
    accTitle: Elegir cómo ejecutar mock-server
    accDescr: Docker lleva a la imagen, Testcontainers o Compose; una suite Java sin Docker usa el lanzador Java; en otro caso, el binario.
    Q1{¿Hay Docker donde se ejecutan las pruebas?}
    Q1 -->|sí| Q2{¿Quién arranca el servidor?}
    Q2 -->|la propia prueba| TC[Testcontainers]
    Q2 -->|tú, o el job de CI| D[docker run, Docker Compose]
    Q2 -->|un clúster de Kubernetes| H[Chart de Helm]
    Q1 -->|no| Q3{¿Es una suite de pruebas Java?}
    Q3 -->|sí| J[Lanzador Java sobre el binario]
    Q3 -->|no| B[El binario de una release]
```

Los ejemplos de esta página arrancan un servidor para las pruebas de un servicio de inventario: el código bajo prueba llama a
`GET /inventory/42` y recibe un pequeño documento JSON.

## Arrancarlo con Docker

La imagen contiene el ejecutable y nada más. Ejecútala publicando el puerto `1080`:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

El servidor está listo cuando su endpoint de estado responde `200`, con su versión y los puertos en los que escucha:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

El health check de la imagen consulta ese mismo endpoint. Descargar, verificar la firma, mapear puertos, límites de memoria
y el directorio `/config` están en [Instalación](installation.md).

## Arrancarlo sin Docker

Cada release adjunta a su release de GitHub el ejecutable para Linux (amd64, arm64) y macOS (Apple silicon, Intel), firmado, con su
checksum y su SBOM. [Instalación](installation.md) tiene los comandos
que lo descargan y verifican. Descomprimido, se arranca con:

```sh
./mock-server run -p 1080
```

Otras dos formas dan el mismo ejecutable: compilarlo desde un clon del repositorio con `cargo build --release`
([Instalación](installation.md)), o copiar `/mock-server` fuera de la imagen, una compilación estática de Linux
que funciona en cualquier host Linux de su arquitectura
([Instalación](installation.md)).

`run` es el subcomando por defecto, así que `./mock-server -p 1080` hace lo mismo, y también los
flags de siempre `./mock-server -serverPort 1080` ([Flags heredados](#flags-heredados)). Todas las opciones están en
[Ejecutar desde la línea de comandos](#ejecutar-desde-la-línea-de-comandos).

## Arrancarlo desde tus pruebas

Un servidor que la propia ejecución de pruebas arranca y detiene no necesita un entorno preparado de antemano. Lo hacen dos formas: un
contenedor, mediante Testcontainers, donde sea que funcione Docker; y, para suites Java, el lanzador Java, que arranca el
binario como un proceso detrás de la API Java que ya usan las pruebas de JUnit y Spring.

De cualquier forma, arranca un servidor para toda la suite y reinícialo entre pruebas: un reinicio tarda milisegundos, un servidor nuevo
mucho más ([Pruebas rápidas](../../../guide/fast-tests.md)).

### Testcontainers

Existen módulos de Testcontainers para Java, JavaScript, Python, Go, .NET, Rust, Ruby y PHP. Cada uno arranca esta imagen
cuando le das su nombre, espera a que el servidor esté listo y elimina el contenedor cuando terminan las pruebas. En
Java:

```java
MockServerContainer mockServer = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
mockServer.start();
```

[Testcontainers](../../../guide/testcontainers.md) tiene el módulo, la dependencia y un ejemplo para cada lenguaje.

### El lanzador Java

Las integraciones de pruebas Java (`ClientAndServer`, la regla de JUnit 4, la extensión de JUnit 5, el listener de pruebas de Spring y
el starter de Spring Boot) arrancan su servidor mediante el artefacto `org.mock-server:mockserver-netty`. El **lanzador
Java** es un artefacto con las mismas clases que en su lugar arranca el binario de este servidor como un proceso aparte, de modo que
esas integraciones, y tus pruebas, funcionan sin cambios sobre él.

Compílalo desde un clon de este repositorio; `make java-launcher` lo instala en tu repositorio Maven local como
`io.github.oxidestack:mockserver-netty:0.1.0` (todavía no está en Maven Central). Luego, en tu build, excluye
`mockserver-netty` de la integración que uses y añade el lanzador en su lugar. Para la extensión de JUnit 5:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-junit-jupiter</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
    <exclusions>
        <exclusion>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-netty</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

Las otras integraciones son `mockserver-junit-rule`, `mockserver-spring-test-listener` y
`mockserver-spring-boot-starter`, con la misma exclusión; el código que llama a `ClientAndServer` por sí mismo solo necesita el
lanzador, en lugar de `mockserver-netty`. Usa los artefactos normales: los `*-no-dependencies` con shading
(`mockserver-junit-jupiter-no-dependencies` y los demás) llevan dentro un `ClientAndServer` propio, que
ninguna exclusión puede quitar.

El lanzador busca el binario en este orden, y no consigue arrancar un servidor, con un mensaje que nombra los tres, cuando
no hay ninguno:

1. la propiedad del sistema `mockServer.binary`, por ejemplo definida en `systemPropertyVariables` de Surefire;
2. la variable de entorno `MOCK_SERVER_BINARY`;
3. `mock-server` en el `PATH`.

La salida de consola del servidor va a la salida estándar de esta JVM o, añadida al final, al archivo que nombra la propiedad del sistema
`mockServer.log`. Cada propiedad del sistema `mockserver.*` de la JVM de pruebas llega a cada servidor que esta arranca como
configuración, leída cuando ese servidor arranca. El servidor se detiene con `stop()`, o cuando la JVM termina; una JVM matada con
`SIGKILL` lo deja en marcha.

Lo que cambia el límite del proceso:

- **Las interioridades de un servidor dentro de la JVM no existen.** `getDnsPort()`, `registerListener`, `setLogEventListener`,
  `getScheduler` y `getRequestsInFlight` lanzan `UnsupportedOperationException`. Para simular DNS, elige tú el puerto con
  `mockserver.dnsPort` y úsalo.
- **Un objeto `Configuration` se convierte en propiedades `-Dmockserver.*`.** Un campo sin forma de propiedad, como uno
  que contiene un objeto Java, lanza una excepción al pasarlo.
- **No se cargan clases Java en el servidor.** Un callback de clase o un `initializationClass` nombran en su lugar un
  [plugin de callbacks](../../../callback-plugins.md). Los archivos se encuentran como en la JVM: el lanzador entrega al servidor el
  class path de la prueba, así que una especificación, un archivo de cuerpo o un inicializador bajo `src/test/resources` se resuelven.

[`docs/divergences.md`](../../../divergences.md) («In-JVM entry points») enumera cada uno de estos cambios con su motivo.

### API de cliente: arrancar y detener

`ClientAndServer` arranca un servidor y da un cliente conectado a él. Arráncalo una vez para la clase de prueba y deténlo
después:

```java
import static org.mockserver.integration.ClientAndServer.startClientAndServer;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void startServer() {
        mockServer = startClientAndServer(1080);
    }

    @AfterAll
    static void stopServer() {
        mockServer.stop();
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // llama al cliente de inventario, apuntando a http://localhost:1080
    }
}
```

`startClientAndServer()` sin puerto elige uno libre, que devuelve `mockServer.getPort()`; con varios puertos
(`startClientAndServer(1080, 1081)`) el servidor escucha en todos. Los ejemplos posteriores omiten los imports
mostrados aquí.

### Ejecutar con una regla de JUnit 4

`MockServerRule` arranca un servidor en un puerto libre antes de la primera prueba de la clase y lo detiene tras la última. Asigna
un cliente a cada campo de tipo `MockServerClient`, y `mockServerRule.getClient()` devuelve el mismo cliente:

```java
public class InventoryClientTest {

    @Rule
    public MockServerRule mockServerRule = new MockServerRule(this);

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // el cliente de inventario llama a http://localhost:<mockServerRule.getPort()>
    }
}
```

Su dependencia es `org.mock-server:mockserver-junit-rule:9.2.0`, con la exclusión anterior. Los constructores:

| Constructor | Servidor |
| --- | --- |
| `MockServerRule(Object target)` | uno por clase de prueba, en un puerto libre |
| `MockServerRule(Object target, boolean perTestSuite)` | con `true`, uno para todas las clases de la JVM |
| `MockServerRule(Object target, Integer... ports)` | uno por clase de prueba, en los puertos dados |
| `MockServerRule(Object target, boolean perTestSuite, Integer... ports)` | ambos |

`getPort()` da el puerto en el que escucha el servidor.

### Ejecutar con una extensión de pruebas de JUnit 5

`MockServerExtension` arranca un servidor antes de la primera prueba de la clase y lo detiene tras la última. Inyecta un
`MockServerClient`, o un `ClientAndServer`, en cualquier constructor, método de ciclo de vida o método de prueba que lo pida:

```java
@ExtendWith(MockServerExtension.class)
class InventoryClientTest {

    private final MockServerClient mockServer;

    InventoryClientTest(MockServerClient mockServer) {
        this.mockServer = mockServer;
    }

    @Test
    void readsTheStockLevel() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // ...
    }
}
```

Un método `@BeforeEach` o un método de prueba recibe el cliente del mismo modo, como parámetro:
`void readsTheStockLevel(MockServerClient mockServer)`.

`@MockServerSettings` fija las opciones de la extensión y registra la propia extensión: ponla sola en la clase,
nunca junto con `@ExtendWith(MockServerExtension.class)`, que arrancaría un segundo servidor en los mismos puertos.

```java
@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {
    // ...
}
```

| Ajuste | Por defecto | Qué hace |
| --- | --- | --- |
| `ports` | un puerto libre | los puertos en los que escucha el servidor |
| `perTestSuite` | `false` | con `true`, un servidor para todas las clases de la JVM |
| `resetBeforeEach` | `false` | con `true`, el servidor se reinicia (expectativas, peticiones registradas y registros) antes de cada prueba, antes de que se ejecute ningún método `@BeforeEach`; con `perTestSuite`, antes de cada prueba de cada clase |

Con la simulación de DNS activada, `getDnsPort()` no está disponible a través del lanzador: pon `mockserver.dnsEnabled=true` y un
`mockserver.dnsPort` de tu elección, y usa ese puerto.

### Ejecutar con un TestExecutionListener de Spring

`@MockServerTest`, de `org.mock-server:mockserver-spring-test-listener:9.2.0`, arranca un servidor en un puerto libre para
las clases de prueba que lo llevan, lo reinicia tras cada prueba y lo detiene cuando termina la JVM. Asigna un cliente a
cada campo `MockServerClient`, y pone el puerto a disposición de tu configuración de Spring:

```java
@RunWith(SpringRunner.class)
@MockServerTest("inventory.url=http://localhost:${mockServerPort}")
@ContextConfiguration(classes = InventoryClientConfig.class)
public class InventoryClientTest {

    @Autowired
    private InventoryClient inventoryClient;   // lee ${inventory.url}

    @MockServerPort
    private Integer mockServerPort;

    private MockServerClient mockServerClient;

    @Test
    public void readsTheStockLevel() {
        mockServerClient
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // inventoryClient.stockOf("42") llama al servidor
    }
}
```

- **Propiedades.** Cada cadena de `@MockServerTest` es una propiedad de prueba; `${mockServerPort}` en ella pasa a ser el puerto del
  servidor. Una propiedad llamada `mockserver.*` configura en su lugar el servidor ([Configuración](configuration.md)), por
  ejemplo `"mockserver.logLevel=WARN"`. El servidor es compartido, así que las propiedades `mockserver.*` de la primera clase
  que lo arranca son las que se conservan.
- **El puerto.** `@MockServerPort` lo inyecta en un campo.
- **DNS.** Con `mockserver.dnsEnabled=true`, `${mockServerDnsPort}` y `@MockServerDnsPort` dan el puerto DNS. Lo
  leen de un servidor dentro de la JVM, que el lanzador no tiene: pon `mockserver.dnsPort` y usa ese valor.
- **Inicializadores.** `mockserver.initializationJsonPath` carga expectativas desde un archivo JSON. Un
  `mockserver.initializationClass` nombra el inicializador de un plugin de callbacks; sin él, el servidor avisa de que el
  ajuste no tiene efecto ([divergencias](../../../divergences.md), «Startup with JVM-only input»).
- **Pruebas en paralelo.** El único servidor sirve a todas las clases, así que las clases que se ejecutan en paralelo ven las expectativas de las demás,
  salvo que cada matcher de petición lleve un valor único de su prueba ([Ejecutar pruebas en
  paralelo](running-tests-in-parallel.md)).

#### Un servidor por servicio

Cuando el código bajo prueba llama a varios servicios, `@MockServerInstance` arranca un servidor para cada uno, cada cual en su propio
puerto libre, y `@InjectMockServer("<name>")` entrega a una prueba el cliente de esa instancia:

```java
@RunWith(SpringRunner.class)
@SpringBootTest
@MockServerInstance(name = "inventory", baseUrlProperties = "inventory.url")
@MockServerInstance(
    name = "payments",
    portProperties = "payments.port",
    initializationJsonPath = "src/test/resources/payments"
)
public class CheckoutTest {

    @InjectMockServer("inventory")
    private MockServerClient inventory;

    @InjectMockServer("payments")
    private MockServerClient payments;

    @Test
    public void reservesStockThenCharges() {
        inventory
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // ejecuta el checkout y luego:
        payments.verify(request().withPath("/payments"), VerificationTimes.once());
    }
}
```

| Atributo | Qué hace |
| --- | --- |
| `name` | el nombre de la instancia: letras, dígitos, `-` y `_`; una vez por clase de prueba y sus superclases |
| `portProperties` | propiedades que se fijan al puerto de la instancia, sobrescribiendo `application.properties` y `@TestPropertySource` |
| `baseUrlProperties` | propiedades que se fijan a su URL base, `http://localhost:<port>` |
| `initializationJsonPath` | expectativas cargadas solo en esta instancia: un archivo, un recurso del class path, un glob como `src/test/resources/payments/*.json`, o un directorio (cada `*.json` directamente en él) |
| `properties` | ajustes `mockserver.*` solo para esta instancia |

Cada instancia también fija `mockserver.<name>.port` y `mockserver.<name>.baseUrl`. Tras cada prueba una instancia se
reinicia y vuelve a cargar sus expectativas iniciales, así que valen para cada prueba, con el tiempo de vida contado desde
ese reinicio. Una instancia se detiene cuando se cierra el último contexto de Spring que la usa: normalmente
cuando termina la JVM, antes para un contexto marcado con `@DirtiesContext` o expulsado de la caché de Spring. Las clases que declaran el mismo nombre y
ajustes comparten la instancia; no llames a `stop()` sobre una inyectada, y no ejecutes en paralelo en una misma JVM clases que comparten una.

### Versiones de Spring Boot

El cliente Java y sus integraciones de pruebas necesitan Java 17 y el espacio de nombres `jakarta`, así que funcionan con Spring Boot 3
y posteriores (Spring Framework 6 y posteriores). El lanzador Java también está compilado para Java 17.

| Spring Boot | Spring Framework | Espacio de nombres | Las integraciones |
| --- | --- | --- | --- |
| 3.x y posteriores | 6 y posteriores | `jakarta` | compatibles |
| 2.x | 5.x | `javax` | no es un objetivo: ejecuta la imagen o el binario y usa el cliente contra él |

### Muchos servidores en una misma ejecución de pruebas

Cada servidor guarda sus expectativas y su registro de eventos en almacenes acotados, cuyos tamaños por defecto siguen la memoria
disponible para él, hasta 15000 expectativas (`maxExpectations`) y 250000 entradas de registro (`maxLogEntries`). Una suite que arranca muchos servidores puede mantenerlos pequeños con el modo de desarrollo,
`-Dmockserver.devMode=true` en la JVM de pruebas, que el lanzador pasa a cada servidor que arranca: ambos almacenes guardan
1000 entradas. Un almacén lleno descarta sus entradas más antiguas, así que una verificación puede dejar de encontrar una petición cuando han
llegado más de 1000 a un servidor; fija tú `mockserver.maxLogEntries` o `mockserver.maxExpectations` para subir cualquiera de los
límites, ya que un tamaño explícito siempre prevalece sobre el modo de desarrollo.

## Ejecutarlo con Docker Compose

Como servicio de Compose, el servidor arranca con los demás servicios de un entorno de pruebas. Este carga las expectativas del servicio de
inventario desde un archivo montado en `/config`:

```yaml
services:
  inventory:
    image: quay.io/oxidestack/mock-server:9.2.1
    ports:
      - "1080:1080"
    environment:
      MOCKSERVER_INITIALIZATION_JSON_PATH: /config/inventory.json
    volumes:
      - ./mocks:/config
```

Cada ajuste es una variable de entorno, `MOCKSERVER_` y el nombre de la propiedad en mayúsculas con guiones bajos
([Configuración](configuration.md)). El mismo servicio, con otros ajustes, cubre las configuraciones habituales:

| Para | Pon |
| --- | --- |
| servir mocks creados a partir de una especificación OpenAPI | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH: /config/inventory-api.yaml` |
| hacer proxy a un servicio real y registrar lo que pasa por él | `MOCKSERVER_PROXY_REMOTE_HOST`, `MOCKSERVER_PROXY_REMOTE_PORT` y `MOCKSERVER_PERSIST_RECORDED_EXPECTATIONS: "true"` con `MOCKSERVER_PERSISTED_RECORDED_EXPECTATIONS_PATH` ([Grabar y reproducir](record-and-replay.md)) |
| hacer proxy a un servicio real y comprobar su tráfico contra una especificación | `command: proxy --to inventory:8080 --validate-openapi /config/inventory-api.yaml` ([Proxy que valida el contrato](#proxy-que-valida-el-contrato)) |
| proxy con latencia y errores añadidos | expectativas que reenvían con un retraso o hacen fallar una parte de las peticiones ([Pruebas de caos](chaos-testing.md)) |

El punto de entrada de la imagen es el ejecutable, así que el `command` de un servicio es su línea de comandos. Las asignaciones de puertos, los archivos de
propiedades y más ejemplos de Compose están en [Instalación](installation.md).

## Ejecutarlo en Kubernetes

El chart de Helm ejecuta el servidor como un Deployment con un Service:

```sh
helm upgrade --install --namespace mock-server --create-namespace \
  --version 9.2.1 mock-server oci://quay.io/oxidestack/charts/mock-server
```

[Helm y Kubernetes](kubernetes.md) cubre la verificación del chart, sus values, la persistencia, TLS, el clustering y
cómo alcanzar el servidor desde tus pruebas. Un servidor compartido por varios equipos o pipelines es el tema de
[Despliegue centralizado](centralised-deployment.md).

## Cargar expectativas al arrancar

Se ejecute como se ejecute, el servidor puede arrancar con expectativas ya preparadas y conservar las creadas después entre
reinicios:

| Para | Línea de comandos | Variable de entorno |
| --- | --- | --- |
| cargar expectativas desde un archivo JSON o un glob | `--init <fileOrGlob>` | `MOCKSERVER_INITIALIZATION_JSON_PATH` |
| recargarlas cuando cambian los archivos | `--watch` | `MOCKSERVER_WATCH_INITIALIZATION_JSON=true` |
| crear expectativas a partir de una especificación OpenAPI | `--openapi <fileOrUrl>` | `MOCKSERVER_INITIALIZATION_OPENAPI_PATH` |
| conservar expectativas en un archivo entre reinicios | `--persist <file> --init <file>` | `MOCKSERVER_PERSIST_EXPECTATIONS=true`, `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH` y `MOCKSERVER_INITIALIZATION_JSON_PATH` nombrando el mismo archivo |

Con la imagen, monta los archivos y nómbralos:

```sh
docker run --rm -p 1080:1080 \
    -v "$(pwd)/mocks:/config" \
    -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
    quay.io/oxidestack/mock-server:9.2.1
```

Un servidor en marcha también acepta expectativas en bloque desde archivos de otras herramientas: un archivo HAR guardado desde la pestaña de red de un
navegador, una colección de Postman, mappings de WireMock y más, mediante `PUT /mockserver/import`. Aquí un navegador grabó una
llamada al servicio de inventario:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=har" --data-binary @- <<'EOF'
{"log": {"version": "1.2", "creator": {"name": "browser", "version": "1"}, "entries": [{
  "request": {"method": "GET", "url": "http://localhost:1080/inventory/42", "headers": [], "queryString": []},
  "response": {"status": 200, "headers": [{"name": "Content-Type", "value": "application/json"}],
    "content": {"mimeType": "application/json", "text": "{\"sku\": \"42\", \"inStock\": 3}"}}}]}}
EOF
```

Desde entonces el servidor responde a esa petición tal como se grabó:

```bash
curl -i http://localhost:1080/inventory/42
```

[Inicializar expectativas](initializing-expectations.md), [Persistir expectativas](persisting-expectations.md) e
[Importar expectativas](importing-expectations.md) tienen los detalles.

## Ejecutar desde la línea de comandos

```text
mock-server [subcommand] [options]
```

### Subcomandos

| Subcomando | Qué hace | Ejemplo |
| --- | --- | --- |
| `run` | arranca el servidor para simular y hacer proxy; el valor por defecto, así que las opciones sueltas son un `run` | `mock-server run -p 1080` |
| `ui` | arranca el servidor y abre el [panel](dashboard.md) en un navegador | `mock-server ui -p 1080` |
| `proxy` | arranca el servidor como proxy de reenvío, un `run --proxy-to` más corto | `mock-server proxy --to inventory.example.com:8080 -p 1080` |
| `openapi` | arranca el servidor con expectativas creadas a partir de una especificación OpenAPI | `mock-server openapi ./inventory-api.yaml -p 1080` |
| `import` | carga expectativas de un archivo JSON en un servidor que ya está en marcha | `mock-server import ./inventory.json -p 1080` |
| `lint` | comprueba archivos de expectativas en busca de expectativas que no pueden coincidir tal como están escritas; no necesita servidor | `mock-server lint ./inventory.json` |
| `demo` | arranca el servidor con expectativas de ejemplo e imprime qué probar | `mock-server demo -p 1080` |
| `version` | imprime la versión y termina | `mock-server version` |
| `help` | imprime el uso del comando, o de un subcomando | `mock-server help run` |

### Opciones de run

| Opción | Qué hace | Propiedad |
| --- | --- | --- |
| `-p`, `--port <ports>` | el puerto, o una lista de puertos separados por comas (`1080,1081`); cada uno sirve HTTP, HTTPS y todos los protocolos de proxy | `serverPort` |
| `--proxy-to <target>` | reenvía a `host:port`, `https://host[:port]` (443 por defecto) o `http://host[:port]` (80) las peticiones con las que no coincide ninguna expectativa; un host sin puerto ni esquema se rechaza | `proxyRemoteHost`, `proxyRemotePort` |
| `--init <fileOrGlob>` | crea expectativas al arrancar a partir de un archivo JSON o un glob | `initializationJsonPath` |
| `--openapi <fileOrUrl>` | crea expectativas al arrancar a partir de una especificación OpenAPI | `initializationOpenAPIPath` |
| `--watch` | recarga los archivos de `--init` o `--openapi` cuando cambian, comprobando cada 5 segundos (`watchInitializationJsonPollPeriodMillis`) | `watchInitializationJson` |
| `--persist <file>` | escribe las expectativas en el archivo a medida que cambian; pasa el mismo archivo a `--init` para cargarlo en el siguiente arranque | `persistExpectations`, `persistedExpectationsPath` |
| `-l`, `--log-level <level>` | `TRACE`, `DEBUG`, `INFO` (el valor por defecto), `WARN`, `ERROR` u `OFF`; también se aceptan `FINEST`, `FINE`, `WARNING` y `SEVERE` | `logLevel` |
| `--dev` | modo de desarrollo: como máximo 1000 expectativas y 1000 entradas de registro, salvo que se fije explícitamente ([Muchos servidores en una misma ejecución de pruebas](#muchos-servidores-en-una-misma-ejecución-de-pruebas)) | `devMode` |
| `--validate-openapi <spec>` | comprueba cada petición reenviada o proxificada, y la respuesta a ella, contra una especificación OpenAPI: un archivo, una URL o el propio documento | `validateProxyOpenAPISpec` |
| `--validate-enforce` | con `--validate-openapi`, rechaza con `400` una petición que incumple la especificación, y sustituye por `502` una respuesta que la incumple | `validateProxyEnforce` |
| `--proxy-setup` | configura el servidor como proxy que intercepta TLS con una autoridad certificadora propia, e imprime los ajustes que necesita un cliente ([Configurar el sistema bajo prueba](configuring-sut.md)) | `proxySetup` |
| `--print-config` | imprime la configuración efectiva y termina ([más abajo](#ver-la-configuración-efectiva)) | |
| `-D<key>=<value>` | fija cualquier propiedad, `-Dmockserver.logLevel=WARN`; repetible | cualquiera |
| `--extensions <classes>` | nombra clases de extensión Java, que este servidor no puede cargar: el arranque falla cuando se nombra alguna ([Extensiones](../../../guide/extensions.md)) | `extensions` |
| `-h`, `--help` | imprime el uso | |

Cada propiedad es `mockserver.<name>`, que también fija su variable de entorno `MOCKSERVER_<NAME>`
([Configuración](configuration.md)).

### Opciones de los demás subcomandos

| Subcomando | Argumentos y opciones |
| --- | --- |
| `proxy` | `--to <target>` (obligatorio, como `--proxy-to` arriba), `-p`, `-l`, `--validate-openapi`, `--validate-enforce` |
| `openapi` | `<fileOrUrl>` (obligatorio), `-p`, `-l` |
| `import` | `<file>` (obligatorio): una expectativa o un array, tal como los escriben `--persist` y la exportación del panel; `-p <port>` (obligatorio) y `-H`, `--host <host>` (`localhost` por defecto) del servidor en marcha |
| `lint` | `<file>...` (uno o más, comprobados juntos en el orden dado); `--json` para el informe en JSON; `--strict` para terminar con `1` ante un aviso |
| `demo` | `-p` (`1080` por defecto), `-l`, `-D<key>=<value>` |

`import` crea cada expectativa, o actualiza la que tiene el mismo `id`, y termina con un estado distinto de cero cuando el
archivo falta o no es válido o no se puede alcanzar el servidor.

`lint` no arranca ningún servidor ni cambia ningún archivo. Nombra cada hallazgo con su archivo y la posición de la expectativa en
él, contada desde 0:

```text
inventory.json [1] any method inventory/7
  WARNING PATH_MISSING_LEADING_SLASH: never matches: request paths always start with /, so use "/inventory/7"
checked 2 expectation(s) in 1 file(s): 0 error(s), 1 warning(s), 0 info
```

Termina con `0` cuando solo encuentra avisos, con `1` ante un aviso bajo `--strict`, y con `1` cuando un archivo
no se puede leer o contiene una expectativa no válida. [Solucionar problemas de coincidencia](../../../guide/troubleshooting-matching.md) explica
cada regla.

`demo` responde a `GET /hello` y `GET /users/{id}`, e imprime la dirección del panel y comandos `curl` para probar.

### Ejemplos

```sh
# los mocks de inventario desde un archivo, recargados cuando cambia
mock-server run -p 1080 --init ./inventory.json --watch

# dos puertos
mock-server run -p 1080,1081

# mocks desde una especificación, y las expectativas creadas después se conservan entre reinicios
mock-server run -p 1080 --openapi ./inventory-api.yaml --persist ./expectations.json

# las peticiones con las que no coincide ninguna expectativa van al servicio real
mock-server run -p 1080 --proxy-to https://inventory.example.com

# comprueba los archivos en CI, fallando ante cualquier aviso
mock-server lint --strict ./inventory.json ./orders.json
```

### Proxy que valida el contrato

Con `--validate-openapi`, un proxy comprueba el tráfico entre un cliente y un servicio real contra la
especificación del servicio. Arranca sin `--validate-enforce`: todo pasa sin cambios, y cada infracción se
registra como un evento `OPENAPI_REQUEST_VALIDATION_FAILED` u `OPENAPI_RESPONSE_VALIDATION_FAILED`, con el método, la
ruta, la infracción y dónde está en el esquema. Los eventos aparecen en el registro y en el panel:

```sh
mock-server proxy --to https://inventory.example.com -p 1080 \
    --validate-openapi ./inventory-api.yaml
```

Cuando el registro esté limpio, añade `--validate-enforce` para detener las infracciones: una petición que incumple la especificación recibe
`400`, y una respuesta que la incumple se sustituye por `502`. Una respuesta en flujo (chunked, o server-sent events) solo
se informa, ya que sus cabeceras han llegado al cliente antes de que su cuerpo esté completo.

### Ver la configuración efectiva

`--print-config` imprime cada propiedad como `name = value   [source]`, siendo la fuente una propiedad del sistema (`-D`), el
archivo de propiedades, una variable de entorno o el valor por defecto; las opciones `-p` y `-l` no forman parte del informe. Una
propiedad cambiada muestra el valor por defecto al que sustituyó, los secretos se imprimen como `***REDACTED***`, y cada clave `mockserver.*` o
`MOCKSERVER_*` que no es una propiedad conocida se lista, con la propiedad que más probablemente quiere decir. Un servidor en marcha
da el mismo informe como JSON; con `nonDefault=true`, solo las propiedades que no están en su valor por defecto:

```bash
curl -s "http://localhost:1080/mockserver/config?nonDefault=true"
```

### De dónde viene un ajuste

Cuando un ajuste se da en varios lugares, gana el primero de estos:

1. la línea de comandos (`-p 1080`);
2. una propiedad del sistema (`-Dmockserver.serverPort=1080`);
3. una variable de entorno, la forma larga `MOCKSERVER_SERVER_PORT` antes que la corta `SERVER_PORT`;
4. el archivo de propiedades, `mockserver.properties`.

[Configuración](configuration.md) da los nombres de cada propiedad y cómo se resuelven las cuatro que posee la línea de
comandos (`serverPort`, `proxyRemoteHost`, `proxyRemotePort`, `logLevel`).

### Flags heredados

Cuatro flags de un solo guion funcionan como siempre, de modo que los scripts existentes y los comandos de contenedor se ejecutan sin
cambios:

| Flag | Lo mismo que |
| --- | --- |
| `-serverPort <ports>` | `run -p <ports>` |
| `-proxyRemoteHost <host>` | el host de `run --proxy-to` |
| `-proxyRemotePort <port>` | el puerto de `run --proxy-to` |
| `-logLevel <level>` | `run -l <level>` |

```sh
mock-server -serverPort 1080 -proxyRemoteHost inventory.example.com -proxyRemotePort 8080 -logLevel WARN
```

### La consola

El servidor escribe sus propias líneas de registro en la consola, cada una con una marca de tiempo UTC, el nivel, el origen y el puerto,
como `INFO mock_server::server: port=1080 started on port: 1080`; `RUST_LOG` las filtra por origen. El registro de
eventos, que muestran `PUT /mockserver/retrieve?type=LOGS` y el panel, es un registro aparte de lo que hizo cada petición
([Operaciones](operations.md), [Depuración](debugging.md)).

## Lanzadores que no arrancan este servidor

Algunos paquetes que arrancan un servidor mock por ti arrancan uno Java, no este servidor. Cada uno tiene aquí un sustituto:

### Homebrew y npx

`brew install mockserver` y `npx -p mockserver-node mockserver run` instalan y arrancan un servidor Java. No se publica ninguna
fórmula de Homebrew ni paquete npm de este servidor: descarga el binario
([Arrancarlo sin Docker](#arrancarlo-sin-docker)) o ejecuta la imagen.

### Plugin de Maven

`mockserver-maven-plugin` arranca un servidor Java dentro de la JVM de Maven, o bifurca uno, y las propias dependencias de un plugin no pueden
sustituirse por el lanzador Java. Para un servidor alrededor de la fase `integration-test`, usa Testcontainers o el lanzador
Java en las propias pruebas, o haz que el build arranque el binario (`mock-server run -p 1080`). El
`initializationJson` del plugin es el `--init` del servidor; su `initializationClass`, una clase Java, se sustituye por expectativas
que crean las pruebas, o por un inicializador JSON ([Inicializar expectativas](initializing-expectations.md)).

### Módulo NPM y plugin de Grunt

`mockserver-node` y su tarea de Grunt descargan y arrancan un servidor Java. Desde Node.js, arranca la imagen (con
el módulo de Node de Testcontainers, [Testcontainers](../../../guide/testcontainers.md)) o el binario como proceso hijo, y usa el cliente
de Node, `mockserver-client`, contra él.

### Archivo web (WAR)

`mockserver-war` y `mockserver-proxy-war` despliegan un servidor Java en un contenedor de servlets. Este servidor no es un WAR:
ejecuta la imagen o el binario junto al contenedor de servlets, detrás de tu propio proxy inverso si ambos deben compartir un nombre de
host.

### Ejecutar mediante una biblioteca cliente (paquete binario)

Los clientes de Node, Python, Ruby, Go, .NET y Rust pueden descargar y arrancar un servidor Java empaquetado (sus
helpers `ensureBinary`, `start`, `BinaryLauncher` y `launcher::start`, dirigidos por `MOCKSERVER_BINARY_BASE_URL`,
`MOCKSERVER_BINARY_CACHE` y `MOCKSERVER_SKIP_BINARY_DOWNLOAD`). No existe tal paquete de este servidor: arranca la
imagen o el binario tú mismo, y usa esas bibliotecas solo como clientes ([Clientes](clients.md)).

### En el mismo proceso, sin servidor HTTP

Un servidor Java también puede ejecutarse dentro de la JVM de pruebas sin ningún puerto, con sus peticiones pasadas como llamadas a métodos (para un
manejador de AWS Lambda, por ejemplo). Este servidor es siempre un proceso con un puerto: usa el `ClientAndServer` del lanzador Java y envía
las peticiones por la interfaz de loopback.
