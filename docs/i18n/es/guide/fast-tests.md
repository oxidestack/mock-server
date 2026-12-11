# Pruebas rápidas

<!-- languages:begin -->
[English](../../../guide/fast-tests.md) · [Русский](../../ru/guide/fast-tests.md) · [中文](../../zh/guide/fast-tests.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/fast-tests.md: d8461ba78afe -->

Un conjunto de pruebas que usa mock-server es rápido cuando arranca el servidor una sola vez y lo restablece entre
pruebas: el restablecimiento tarda milisegundos, un arranque tarda lo que Docker necesita para crear un contenedor. Esta
página muestra ese patrón para Java, JavaScript y Python, cómo conservar un servidor entre ejecuciones locales, cómo
acotar su memoria y cómo las pruebas de Java pueden ejecutarlo sin ningún contenedor.

```mermaid
flowchart TD
    accTitle: Un servidor por conjunto, restablecido antes de cada prueba
    S[Empieza el conjunto] --> U[Arrancar mock-server una vez]
    U --> R[PUT /mockserver/reset]
    R --> T[Prueba: crear expectativas, ejecutar, verificar]
    T --> M{¿Más pruebas?}
    M -->|sí| R
    M -->|no| X[Detener mock-server]
```

Los ejemplos simulan un servicio de inventario, como en [Primeros pasos](getting-started.md): cada prueba configura su
propia respuesta para `GET /inventory/42`.

## Arrancar una vez, restablecer antes de cada prueba

Un **restablecimiento** (reset) elimina todas las expectativas y todas las peticiones registradas, de modo que la
siguiente prueba empieza con un servidor vacío. Restablece antes de cada prueba y no después: así una prueba que falla a
medias, o una ejecución que interrumpiste, no puede dejar nada para la siguiente.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.testcontainers.containers.MockServerContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class InventoryClientTest {

    // static: un contenedor para todas las pruebas de la clase
    @Container
    static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"));

    static MockServerClient mockServer;

    @BeforeAll
    static void connect() {
        mockServer = new MockServerClient(inventory.getHost(), inventory.getServerPort());
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @Test
    void reportsItemInStock() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));
        // llama al código bajo prueba con inventory.getEndpoint() como URL base del servicio de inventario
    }

    @Test
    void reportsItemSoldOut() {
        mockServer
            .when(request().withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 0}"));
        // ...
    }
}
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

// el servidor se arranca una vez para toda la ejecución, por ejemplo como servicio de CI en el puerto 1080
const mockServer = mockServerClient('localhost', 1080);

beforeEach(async () => {
  await mockServer.reset();
});

test('reports an item in stock', async () => {
  await mockServer.mockAnyResponse({
    httpRequest: { path: '/inventory/42' },
    httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
  });
  // llama al código bajo prueba con http://localhost:1080 como URL base del servicio de inventario
});
```

**Python**

```python
import pytest
from mockserver import MockServerClient, HttpRequest, HttpResponse


@pytest.fixture(scope="session")
def mock_server():
    # el servidor se arranca una vez para toda la ejecución, por ejemplo como servicio de CI en el puerto 1080
    return MockServerClient("localhost", 1080)


@pytest.fixture(autouse=True)
def reset_mock_server(mock_server):
    mock_server.reset()


def test_reports_item_in_stock(mock_server):
    mock_server.when(HttpRequest(path="/inventory/42")).respond(
        HttpResponse(body='{"sku": "42", "inStock": 3}')
    )
    # llama al código bajo prueba con http://localhost:1080 como URL base del servicio de inventario
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

El restablecimiento responde `200 OK`. Después, el servidor no tiene ninguna expectativa, así que el artículo vuelve a ser
desconocido:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

Cuando solo debe desaparecer parte del estado, bórralo de forma selectiva ([Borrado y restablecimiento](clearing-and-resetting.md)).
Cuando las pruebas de un conjunto se ejecutan en paralelo contra un servidor, cada una necesita sus propias expectativas
y peticiones ([Ejecutar pruebas en paralelo](running-tests-in-parallel.md)).

## Conservar el servidor entre ejecuciones locales

Mientras editas y vuelves a ejecutar pruebas, Testcontainers puede conservar el contenedor de la ejecución anterior:
llama a `withReuse(true)` en el contenedor y establece `testcontainers.reuse.enable=true` en
`~/.testcontainers.properties` ([reutilización de Testcontainers](https://java.testcontainers.org/features/reuse/)). Un
servidor reutilizado aún conserva lo que dejó la última ejecución, que el restablecimiento antes de cada prueba elimina;
con la reutilización, la primera prueba de la ejecución es la que lo borra.

```java
@Container
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withReuse(true);
```

Para JavaScript, Python y cualquier otro lenguaje, lo mismo vale para un servidor que arrancas tú y dejas en marcha:
`docker run -d -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1`, una vez, y un restablecimiento antes de cada prueba.

## Ejecutarlo sin contenedor desde Java

El [lanzador de Java](../../../java-launcher.md) es un artefacto `mockserver-netty` cuyo `ClientAndServer` arranca el
binario `mock-server` como proceso hijo de la JVM de la prueba. No interviene ningún demonio de Docker, así que solo se
crea el proceso. Ponlo en lugar de `org.mock-server:mockserver-netty`:

```xml
<dependency>
    <groupId>io.github.oxidestack</groupId>
    <artifactId>mockserver-netty</artifactId>
    <version>0.1.0</version>
    <scope>test</scope>
</dependency>
```

Se compila a partir de este repositorio y aún no está publicado: `make java-launcher` lo instala en tu repositorio Maven
local. Encuentra el binario mediante la propiedad de sistema `mockServer.binary`, luego la variable de entorno
`MOCK_SERVER_BINARY` y después `mock-server` en el `PATH`.

Arranca el servidor en un puerto libre, una vez por clase:

```java
import org.junit.jupiter.api.AfterAll;
import org.mockserver.integration.ClientAndServer;

class InventoryClientTest {

    static ClientAndServer mockServer;

    @BeforeAll
    static void start() {
        mockServer = ClientAndServer.startClientAndServer(0); // 0: cualquier puerto libre
        // el código bajo prueba llama a http://localhost:<mockServer.getLocalPort()>
    }

    @BeforeEach
    void reset() {
        mockServer.reset();
    }

    @AfterAll
    static void stop() {
        mockServer.stop();
    }
}
```

La extensión de JUnit 5 (`@MockServerSettings` de `mockserver-junit-jupiter`, con su propio `mockserver-netty` excluido en
favor del lanzador) hace por ti el mismo arranque y parada; [Ejecutar el servidor](running.md) describe sus opciones.

Cuál elegir:

| El lanzador de Java | Un contenedor |
| --- | --- |
| no necesita Docker | necesita Docker |
| arranca un proceso, nada más | crea un contenedor en cada arranque en frío, salvo que se reutilice |
| ejecuta el binario compilado para la máquina de pruebas | ejecuta la imagen, igual en todas las máquinas |
| comparte la red de la máquina de pruebas | tiene su propia red, como en una prueba de integración de varios servicios |
| solo Java | todos los lenguajes |

En cualquier caso, un callback de clase se ejecuta como [plugin de callback](../../../callback-plugins.md), no en la JVM
de la prueba.

## Acotar su memoria

El servidor guarda dos cosas que crecen: el **registro de eventos**, que contiene las peticiones registradas y lo que el
servidor hizo con ellas, y las expectativas. Cada una está acotada por un número, `maxLogEntries` y `maxExpectations`.
Sus valores por defecto se derivan de la memoria que el servidor puede usar: el límite de memoria del contenedor cuando
lo tiene, y si no, la memoria de la máquina. Sin límite en una máquina grande son 250 000 entradas de registro y 15 000
expectativas. Por eso un límite de memoria en el contenedor también reduce las cotas:

```java
static MockServerContainer inventory = new MockServerContainer(
        DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
            .asCompatibleSubstituteFor("mockserver/mockserver"))
    .withCreateContainerCmdModifier(cmd ->
        cmd.getHostConfig().withMemory(512 * 1024 * 1024L).withMemorySwap(512 * 1024 * 1024L));
```

Para establecer una cota directamente, indícala como variable de entorno, por ejemplo un registro de 10 000 entradas, que
es de sobra para un conjunto que se restablece entre pruebas:

```java
inventory.withEnv("MOCKSERVER_MAX_LOG_ENTRIES", "10000");
```

Un tamaño de heap en `JAVA_TOOL_OPTIONS` (`-Xmx128m`) se lee del mismo modo: fija la memoria de la que se toman los
valores por defecto, aquí 13 824 entradas de registro y 11 059 expectativas. Cualquier otra opción de esa variable no
tiene efecto, y el servidor avisa al arrancar, nombrando cada una. [Operaciones](operations.md) indica la memoria que
ocupa cada entrada, y la página de [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) la memoria medida
del servidor bajo carga.

## Adónde ir después

| Para | Lee |
| --- | --- |
| saber qué ocurre al arrancar y medirlo | [Tiempo de arranque](startup-time.md) |
| ejecutar los módulos de Testcontainers en otros lenguajes | [Testcontainers](testcontainers.md) |
| elegir entre la imagen, el binario, Helm y el lanzador de Java | [Ejecutar el servidor](running.md) |
| obtener el cliente de tu lenguaje | [Clientes](clients.md) |
