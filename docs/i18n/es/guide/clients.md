# Clientes

<!-- languages:begin -->
[English](../../../guide/clients.md) · [Русский](../../ru/guide/clients.md) · [中文](../../zh/guide/clients.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/clients.md: 44539c12526a -->

Tus pruebas crean expectativas y comprueban lo que pasó por el servidor a través de su **plano de control**, la API REST
bajo `/mockserver/` en el puerto `1080`. Puedes llamarla con cualquier cliente HTTP, o usar una biblioteca cliente que la
envuelva en el lenguaje de tus pruebas: hay una para Java, JavaScript, Python, Ruby, Go, .NET, Rust y PHP. Esta página dice
dónde conseguir cada biblioteca, cómo apuntarla a este servidor y cómo se llama cada llamada en cada lenguaje.

```mermaid
flowchart LR
    accTitle: Todas las bibliotecas cliente envían las mismas peticiones REST al plano de control
    J[Cliente Java] --> API
    N[Cliente Node] --> API
    P[Cliente Python] --> API
    O[Clientes Ruby, Go, .NET, Rust, PHP] --> API
    C[curl o cualquier cliente HTTP] --> API
    API["PUT /mockserver/expectation, /verify, /retrieve, /clear, /reset"] --> M[mock-server en el puerto 1080]
```

Una biblioteca no añade nada que el servidor no haga: cada llamada es una petición al plano de control, así que todo lo que
envía una biblioteca también lo puede enviar `curl`, y la [Referencia de la API](api.md) lo documenta. Qué versiones de las
bibliotecas se ejecutan contra este servidor en CI está en [Compatibilidad de clientes](../../../guide/client-compatibility.md). La versión
de las bibliotecas es `9.2.0`, la versión de la API REST que sirve este servidor.

Los ejemplos siguen un escenario de [Primeros pasos](../../../guide/getting-started.md): el código bajo prueba lee el nivel de existencias
del artículo 42 de un servicio de inventario, `GET /inventory/42`, y la prueba simula ese servicio.

## Elige un cliente

| Lenguaje | Paquete | Instalación | Requiere |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-client-java` en Maven Central | Maven o Gradle, abajo | Java 17 |
| [JavaScript](#javascript) | `mockserver-client` en npm | `npm install --save-dev mockserver-client@9.2.0` | Node.js |
| [Python](#python) | `mockserver-client` en PyPI | `pip install mockserver-client==9.2.0` | Python 3.9 |
| [Ruby](#ruby) | gem `mockserver-client` | `gem install mockserver-client -v 9.2.0` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9` | `go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0` | Go 1.21 |
| [.NET](#net) | `MockServerClient` en NuGet | `dotnet add package MockServerClient --version 9.2.0` | .NET Standard 2.0 o .NET 8 |
| [Rust](#rust) | crate `mockserver-client` | `cargo add --dev mockserver-client@9.2.0` | Rust 1.75 |
| [PHP](#php) | `mock-server/mockserver-client` en Packagist | `composer require --dev mock-server/mockserver-client:9.2.0` | PHP 8.1 |

¿Tu lenguaje no está en la lista? Envía las peticiones de las pestañas **REST API** de más abajo con el cliente HTTP de tu
lenguaje.

## Manejar el servidor desde una prueba

Con el servidor en marcha en `localhost:1080` ([Ejecutar el servidor](../../../guide/running.md)), una prueba hace tres cosas a través de
su cliente: crea la expectativa antes de que se ejecute el código bajo prueba, verifica después que el código pidió el
artículo 42 exactamente una vez y restablece el servidor para la siguiente prueba.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );

// ... ejecuta el código bajo prueba ...

mockServer.verify(request().withMethod("GET").withPath("/inventory/42"), VerificationTimes.exactly(1));
mockServer.reset();
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});

// ... ejecuta el código bajo prueba ...

await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1); // al menos 1, como máximo 1
await mockServer.reset();
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, VerificationTimes

with MockServerClient("localhost", 1080) as mock_server:
    mock_server.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(
            status_code=200,
            headers={"Content-Type": ["application/json"]},
            body='{"sku": "42", "inStock": 3}',
        )
    )

    # ... ejecuta el código bajo prueba ...

    mock_server.verify(HttpRequest(method="GET", path="/inventory/42"), VerificationTimes.exactly(1))
    mock_server.reset()
```

**Ruby**

```ruby
require 'mockserver-client'

mock_server = MockServer::Client.new('localhost', 1080)

mock_server.when(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42')
).respond(
  MockServer::HttpResponse.new(
    status_code: 200,
    headers: { 'Content-Type' => ['application/json'] },
    body: '{"sku": "42", "inStock": 3}'
  )
)

# ... ejecuta el código bajo prueba ...

mock_server.verify(
  MockServer::HttpRequest.new(method: 'GET', path: '/inventory/42'),
  times: MockServer::VerificationTimes.exactly(1)
)
mock_server.reset
mock_server.close
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

mockServer := mockserver.New("localhost", 1080)

_, err := mockServer.When(
    mockserver.Request().Method("GET").Path("/inventory/42"),
).Respond(
    mockserver.Response().
        StatusCode(200).
        Header("Content-Type", "application/json").
        Body(`{"sku": "42", "inStock": 3}`),
)
if err != nil {
    t.Fatal(err)
}

// ... ejecuta el código bajo prueba ...

if err := mockServer.Verify(
    mockserver.Request().Method("GET").Path("/inventory/42"),
    mockserver.ExactlyTimes(1),
); err != nil {
    t.Fatal(err)
}
mockServer.Reset()
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var mockServer = new MockServerClient("localhost", 1080);

mockServer.When(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithHeader("Content-Type", "application/json")
        .WithBody("{\"sku\": \"42\", \"inStock\": 3}")
);

// ... ejecuta el código bajo prueba ...

mockServer.Verify(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
mockServer.Reset();
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

let mock_server = ClientBuilder::new("localhost", 1080).build()?;

mock_server
    .when(HttpRequest::new().method("GET").path("/inventory/42"))
    .respond(
        HttpResponse::new()
            .status_code(200)
            .header("Content-Type", "application/json")
            .body(r#"{"sku": "42", "inStock": 3}"#),
    )?;

// ... ejecuta el código bajo prueba ...

mock_server.verify(
    HttpRequest::new().method("GET").path("/inventory/42"),
    VerificationTimes::exactly(1),
)?;
mock_server.reset()?;
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\VerificationTimes;

$mockServer = new MockServerClient('localhost', 1080);

$mockServer->when(
    HttpRequest::request()->method('GET')->path('/inventory/42')
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->header('Content-Type', 'application/json')
        ->body('{"sku": "42", "inStock": 3}')
);

// ... ejecuta el código bajo prueba ...

$mockServer->verify(
    HttpRequest::request()->method('GET')->path('/inventory/42'),
    VerificationTimes::exactly(1)
);
$mockServer->reset();
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'

# el código bajo prueba envía esta petición
curl -i http://localhost:1080/inventory/42

curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'

curl -i -X PUT http://localhost:1080/mockserver/reset
```

<!-- /tabs -->

### Cuando falla una verificación

El servidor responde a una verificación que no se cumple con `406 Not Acceptable` y un mensaje que lista las peticiones que
recibió; cada biblioteca convierte esa respuesta en el fallo propio de su lenguaje, con el mismo mensaje:

| Cliente | Una verificación fallida | No se puede llegar al servidor |
| --- | --- | --- |
| Java | lanza `AssertionError` | lanza una excepción no comprobada |
| JavaScript | la promesa devuelta se rechaza | la promesa devuelta se rechaza |
| Python | lanza `mockserver.exceptions.MockServerVerificationError`, un `AssertionError` | lanza `MockServerConnectionError` |
| Ruby | lanza `MockServer::VerificationError` | lanza `MockServer::ConnectionError` |
| Go | devuelve un `*mockserver.VerificationError` | devuelve un error |
| .NET | lanza `MockServer.Client.Exceptions.VerificationException` | lanza `MockServerClientException` |
| Rust | devuelve `Err(Error::VerificationFailure(message))` | devuelve otro `Err` |
| PHP | lanza `MockServer\Exception\VerificationException` | lanza `MockServer\Exception\ConnectionException` |

Como los fallos de Java y Python son `AssertionError`, un framework de pruebas los informa como aserciones fallidas, no como
errores. [Verificación](../../../guide/verification.md) muestra el mensaje y todos los tipos de verificación.

## Iniciar el servidor para las pruebas

Las bibliotecas hablan con un servidor; ninguna inicia este. Inicia mock-server antes de que se ejecuten las pruebas, como
imagen, como binario o como módulo de Testcontainers ([Ejecutar el servidor](../../../guide/running.md), [Testcontainers](../../../guide/testcontainers.md)),
y apunta el cliente a su host y puerto.

Varias bibliotecas tienen también una llamada que descarga e inicia un paquete de servidor propio: `setupMockServer()` en
JavaScript (mediante el paquete `mockserver-node`), el fixture `mockserver` de pytest cuando `MOCKSERVER_HOST` no está
definido, `MockServer::BinaryLauncher` en Ruby, `mockserver.StartServer` en Go, `MockServerBinaryLauncher.Start` en .NET,
`mockserver_client::launcher::start` en Rust y `BinaryLauncher` en PHP. Ese paquete es un servidor Java, no mock-server, así
que omite estas llamadas y conéctate al servidor que iniciaste.

## Java

### Añadir la dependencia

El cliente Java es `mockserver-client-java`, en el grupo `org.mock-server` de Maven Central. Maven:

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-client-java</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

Gradle:

```kotlin
testImplementation("org.mock-server:mockserver-client-java:9.2.0")
```

Su POM declara sus propias dependencias (Netty, Jackson y otras), que Maven y Gradle resuelven junto con las tuyas. Si esas
versiones chocan con las de tu proyecto, usa en su lugar **`mockserver-client-java-no-dependencies`** en la misma versión:
las mismas clases, con todas las dependencias incluidas en el jar bajo nombres de paquete reubicados, y un POM que no declara
ninguna. Ambas formas funcionan con este servidor sin cambios.

Para mantener varios artefactos `org.mock-server` en una misma versión, importa la lista de materiales, `mockserver-bom`, y
declara los artefactos sin versión. Fija solo las versiones de los artefactos `org.mock-server`, nunca las de sus
dependencias de terceros:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.mock-server</groupId>
            <artifactId>mockserver-bom</artifactId>
            <version>9.2.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

En Gradle lo equivalente es `testImplementation(platform("org.mock-server:mockserver-bom:9.2.0"))`.

### Conectarse al servidor

`new MockServerClient(host, port)` se conecta al servidor en esa dirección; un tercer argumento añade una ruta de contexto,
para un servidor tras un proxy inverso en, por ejemplo, `/mocks`. `MockServerClient.builder()` nombra cada opción, con
`localhost` y `1080` por defecto:

```java
MockServerClient mockServer = MockServerClient.builder()
    .host("mocks.internal.example.com")
    .port(1080)
    .contextPath("/mocks")
    .secure(true)
    .build();
```

| Método del builder (o método de un cliente) | Qué hace |
| --- | --- |
| `secure(true)` (`withSecure(true)`) | habla HTTPS con el plano de control; el servidor acepta HTTP y HTTPS en el mismo puerto ([TLS](../../../guide/tls.md)) |
| `controlPlaneJWT(token)` (`withControlPlaneJWT(token)`) | envía `Authorization: Bearer <token>` en cada petición al plano de control; la forma con `Supplier<String>` se consulta de nuevo en cada petición, para un token que caduca |
| `controlPlaneBasicAuthentication(user, password)` (`withControlPlaneBasicAuthentication(...)`) | envía en su lugar un nombre de usuario y una contraseña; el servidor los acepta solo por HTTPS, así que define también `secure(true)` |
| `proxyConfiguration(...)` | llega al servidor a través de un proxy HTTP |
| `requestOverride(request)` | combina los campos dados en cada petición que envía el cliente |

[Autenticación del plano de control](control-plane-auth.md) explica cómo activar la autenticación en el servidor. Cuando se
definen a la vez un JWT y un nombre de usuario, el cliente envía el JWT.

### Las demás llamadas

Además de las llamadas que tiene todo cliente ([Cómo se llama cada llamada](#cómo-se-llama-cada-llamada)), el cliente Java
envuelve estos endpoints:

| Llamada | Endpoint | Qué hace |
| --- | --- | --- |
| `upsert(expectations...)` | `PUT /mockserver/expectation` | crea expectativas construidas como objetos `Expectation`, o reemplaza la que tenga el mismo `id` |
| `importExpectations(json)`, `importExpectationsFromFile(path)` | `PUT /mockserver/expectation` | carga expectativas desde JSON, una o un array, con la forma que devuelve `retrieveActiveExpectations` |
| `importDocument(json, format)` | `PUT /mockserver/import` | importa como expectativas un documento HAR, Postman, Pact, WireMock, Mountebank o Mockoon; un `format` vacío deja que el servidor lo detecte ([Importar expectativas](../../../guide/importing-expectations.md)) |
| `retrieveActiveExpectationsById(id)`, `retrieveRecordedRequestsById(id)` y las demás formas `...ById` | `PUT /mockserver/retrieve` | limita una recuperación a lo que coincidió con una expectativa |
| `retrieveMode()`, `setMode(mode)` | `GET` y `PUT /mockserver/mode` | lee y establece el modo de funcionamiento |
| `deleteLoadScenario(name)` | `DELETE /mockserver/loadScenario/{name}` | detiene y elimina un escenario de carga ([Inyección de carga](../../../guide/load-injection.md)) |
| `replay(request)` | `PUT /mockserver/replay` | vuelve a enviar una petición grabada al servicio real al que iba dirigida y devuelve la respuesta de ese servicio |
| `retrieveMetrics()` | `PUT /mockserver/retrieve?type=METRICS` | devuelve los contadores del servidor como JSON |
| `scrapeMetrics()` | `GET /mockserver/metrics` | devuelve el texto de Prometheus, cuando el servidor tiene `metricsEnabled` definido |
| `hasStarted()`, `hasStopped()` | `PUT /mockserver/status` | consulta hasta que el servidor responde, o hasta que deja de responder |
| `stop()`, `stopAsync()` | `PUT /mockserver/stop` | detiene el servidor |

`importDocument` rechaza `format=recording`, que carga tráfico grabado en el registro de eventos en lugar de crear
expectativas: envía esa petición tú mismo al endpoint. Un mapeo de stub de WireMock, por ejemplo:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/import?format=wiremock" -d '{
  "mappings": [
    {
      "request": { "method": "GET", "url": "/inventory/42" },
      "response": { "status": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
    }
  ]
}'
```

El servidor responde con las expectativas que creó y una lista `warnings` de todo lo del documento que no pudo representar;
`importDocument` registra esas advertencias.

### Kotlin

`mockserver-client-kotlin` añade un DSL al cliente Java: builders y funciones de extensión sobre `MockServerClient`, de modo
que una expectativa se lee como un solo bloque de Kotlin. Incorpora `mockserver-client-java` y la biblioteca estándar de
Kotlin:

```kotlin
testImplementation("org.mock-server:mockserver-client-kotlin:9.2.0")
```

```kotlin
import org.mockserver.client.MockServerClient
import org.mockserver.client.kotlin.expect
import org.mockserver.client.kotlin.verify
import org.mockserver.verify.VerificationTimes

val mockServer = MockServerClient("localhost", 1080)

mockServer.expect {
    request {
        method = "GET"
        path = "/inventory/42"
    }
    respond {
        status = 200
        header("Content-Type", "application/json")
        json("""{ "sku": "42", "inStock": 3 }""")
    }
}

// ... ejecuta el código bajo prueba ...

mockServer.verify(VerificationTimes.exactly(1)) { method = "GET"; path = "/inventory/42" }
```

Un bloque de expectativa admite `id`, `times`, `timeToLive` y exactamente un `request { }` y una acción: `respond`, `forward`
o `error`. El DSL lanza `IllegalStateException` antes de enviar nada cuando falta la petición o la acción, o se repite.
`verifySequence { request { ... } }`, `clear { ... }`, `retrieveRecordedRequests { ... }` y
`retrieveActiveExpectations { ... }` admiten el mismo bloque de petición, y los builders independientes `request { }`,
`response { }` y `expectation { }` devuelven los objetos de Java, para cualquier método del cliente Java. Las llamadas
bloquean, igual que las del cliente Java: desde una corrutina, ejecútalas en `withContext(Dispatchers.IO)`.

### Spring Boot

`mockserver-spring-boot-starter` registra un bean `MockServerClient` en una aplicación Spring Boot, conectado a un servidor
que inicia cuando arranca el contexto y detiene cuando el contexto se cierra. Está desactivado hasta que una propiedad lo
activa, así que mantén las propiedades en un perfil de pruebas o de desarrollo:

```properties
mockserver.enabled=true
mockserver.port=1080
```

| Propiedad | Por defecto | Qué hace |
| --- | --- | --- |
| `mockserver.enabled` | `false` | inicia el servidor y registra el bean |
| `mockserver.port` | `0` | el puerto del servidor; `0` toma uno libre, que devuelve `getPort()` en el bean |
| `mockserver.initialization-json` | ninguno | un archivo de expectativas que el servidor carga al arrancar ([Inicializar expectativas](../../../guide/initializing-expectations.md)) |
| `mockserver.log-level` | ninguno | el nivel de log del servidor: `WARN`, `INFO`, `DEBUG` u `OFF` |

El bean se puede inyectar como `MockServerClient` o `ClientAndServer`; un bean tuyo lo reemplaza. El starter inicia el
servidor mediante `ClientAndServer`, como la regla de JUnit 4, la extensión de JUnit 5 y el listener de pruebas de Spring:
[Ejecutar el servidor](../../../guide/running.md) indica qué dependencias hacen que ese sea el binario de mock-server.

### Artefactos que inician un servidor

Los demás artefactos `org.mock-server` inician un servidor dentro de la JVM de la prueba. Con este servidor se usa la forma
simple de cada uno, con `mockserver-netty` excluido y el lanzador de Java añadido en su lugar ([Ejecutar el
servidor](../../../guide/running.md)); sus formas `-no-dependencies` llevan un servidor Java dentro del jar, que ninguna exclusión quita.

| Artefacto | Qué te da | Con este servidor |
| --- | --- | --- |
| `mockserver-netty` | `ClientAndServer`, que inicia un servidor y es su cliente | sustituido por el lanzador de Java |
| `mockserver-junit-rule` | una `@Rule` de JUnit 4 | forma simple, con el lanzador |
| `mockserver-junit-jupiter` | una extensión de JUnit 5, `@MockServerSettings` | forma simple, con el lanzador |
| `mockserver-spring-test-listener` | un `TestExecutionListener` de Spring, `@MockServerTest` | forma simple, con el lanzador |
| `mockserver-spring-boot-starter` | el bean de [Spring Boot](#spring-boot) | forma simple, con el lanzador |
| `mockserver-integration-testing` | ayudantes de aserción y clases base para pruebas de integración | cualquiera de las dos formas |
| `mockserver-netty:9.2.0:jar-with-dependencies` | un servidor ejecutado como `java -jar` | en su lugar, el binario de mock-server ([Instalación](installation.md)) |
| `mockserver-maven-plugin`, `mockserver-war`, `mockserver-proxy-war` | un servidor iniciado por una compilación de Maven, o desplegado en un contenedor de servlets | ninguno: inicia la imagen o el binario ([Ejecutar el servidor](../../../guide/running.md)) |

## JavaScript

El cliente de Node es el paquete `mockserver-client` de npm:

```sh
npm install --save-dev mockserver-client@9.2.0
```

`mockServerClient(host, port)` devuelve un cliente cuyas llamadas devuelven todas una promesa. La firma completa es
`mockServerClient(host, port, contextPath, tls, caCertPemFilePath, options)`; con `tls` en `true` habla HTTPS, y `options`
admite:

| Opción | Qué hace |
| --- | --- |
| `bearerToken`, o `bearerTokenSupplier` (una función que se consulta de nuevo en cada petición) | envía `Authorization: Bearer <token>` en cada petición al plano de control |
| `basicAuthUsername`, `basicAuthPassword` | envía en su lugar un nombre de usuario y una contraseña, que el servidor acepta solo por HTTPS |
| `clientCertPemFilePath`, `clientKeyPemFilePath` | presenta un certificado de cliente, para un servidor que exige TLS mutuo |
| `callbackWebSocketTimeoutMillis` | cuánto espera un callback o punto de interrupción a que se acepte su WebSocket; `10000` por defecto |

```javascript
const mockServer = mockServerClient('localhost', 1080, undefined, true, undefined, {
  bearerTokenSupplier: () => tokens.current(),
});
```

Los callbacks que responde tu código Node (`mockWithCallback`) y los puntos de interrupción mantienen abierto un WebSocket
con el servidor, lo que mantiene vivo el proceso de Node. `close()` los cierra, y `reset()` también. Los comparten todos los
clientes del proceso apuntados al mismo host, puerto y ruta de contexto, así que cerrar los de un cliente los cierra todos.

El paquete resuelve sus archivos mediante un mapa `exports`. Las rutas que puedes importar son el propio paquete
(`mockserver-client`, con importaciones nombradas de módulos ES como `import { mockServerClient } from 'mockserver-client'`)
y `mockserver-client/` seguido de `mockServerClient`, `llm`, `mcpMockBuilder`, `a2aMockBuilder`, `setupMockServer`,
`sendRequest` o `webSocketClient`; `mockServer` y `llmTypes` contienen solo tipos de TypeScript. Los tipos hacen referencia
al `Buffer` de Node, así que un proyecto de TypeScript necesita `@types/node`, y `"node"` en `types` cuando su
`tsconfig.json` los enumera.

El mismo cliente funciona en un navegador: `mockServerClient.js`, en el paquete y en el repositorio de código fuente del
cliente, define el global `mockServerClient` cuando se carga con una etiqueta `<script>`. La página llama entonces al plano
de control desde otro origen, algo que el servidor permite una vez definido `enableCORSForAPI` ([CORS](cors.md)).

El paquete `mockserver-node` y sus tareas de Grunt inician un servidor Java y no sirven con mock-server: inicia el servidor
antes de la ejecución de las pruebas ([Iniciar el servidor para las pruebas](#iniciar-el-servidor-para-las-pruebas)).

## Python

El cliente de Python es el paquete `mockserver-client` de PyPI:

```sh
pip install mockserver-client==9.2.0
```

Tiene dos clientes con las mismas llamadas: `MockServerClient`, que bloquea, y `AsyncMockServerClient`, cuyas llamadas son
corrutinas. Ambos funcionan como gestores de contexto, que cierran las conexiones del cliente al final del bloque:

```python
import asyncio

from mockserver import AsyncMockServerClient, HttpRequest, HttpResponse

async def main():
    async with AsyncMockServerClient("localhost", 1080) as mock_server:
        await mock_server.when(
            HttpRequest(method="GET", path="/inventory/42")
        ).respond(
            HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
        )

asyncio.run(main())
```

El constructor admite `context_path`, `secure`, `ca_cert_path`, `tls_verify`, `client_cert_path` y `client_key_path` para
TLS, y `control_plane_bearer_token`, `control_plane_bearer_token_supplier` o `control_plane_basic_auth=(user, password)` para
un plano de control autenticado.

Instalar el paquete registra también un fixture de pytest, `mockserver`: un cliente restablecido antes y después de cada
prueba. Define `MOCKSERVER_HOST` y `MOCKSERVER_PORT` con el servidor que iniciaste, y el fixture se conecta a él:

```python
from mockserver import HttpRequest, HttpResponse

def test_reads_the_stock_level(mockserver):
    mockserver.when(
        HttpRequest(method="GET", path="/inventory/42")
    ).respond(
        HttpResponse(status_code=200, body='{"sku": "42", "inStock": 3}')
    )
```

```sh
MOCKSERVER_HOST=localhost MOCKSERVER_PORT=1080 pytest
```

## Ruby

El cliente de Ruby es el gem `mockserver-client`. En un `Gemfile`:

```ruby
gem 'mockserver-client', '9.2.0'
```

`MockServer::Client.new(host, port)` admite las palabras clave `context_path:`, `secure:`, `ca_cert_path:`, `tls_verify:` y
`control_plane_basic_auth:`. Si se le da un bloque, le pasa el cliente y lo cierra después del bloque. `include MockServer`
al principio de un archivo permite escribir `HttpRequest` en lugar de `MockServer::HttpRequest`.

```ruby
require 'mockserver-client'
include MockServer

Client.new('localhost', 1080) do |mock_server|
  mock_server.when(
    HttpRequest.new(method: 'GET', path: '/inventory/42')
  ).respond(
    HttpResponse.new(status_code: 200, body: '{"sku": "42", "inStock": 3}')
  )
end
```

## Go

El cliente de Go es un módulo del repositorio de código fuente del cliente:

```sh
go get github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9@v9.2.0
```

`mockserver.New(host, port, options...)` admite opciones para la conexión: `WithTLS()`, `WithContextPath(path)`,
`WithCACertPEMPath(path)`, `WithClientCertPEM(certPath, keyPath)`, `WithTimeout(duration)`,
`WithControlPlaneBearerToken(token)`, `WithControlPlaneBearerTokenSupplier(func)` y
`WithControlPlaneBasicAuthentication(user, password)`. Cada llamada devuelve un `error` como último resultado:

```go
mockServer := mockserver.New("localhost", 1080, mockserver.WithTimeout(5*time.Second))

requests, err := mockServer.RetrieveRecordedRequests(mockserver.Request().Path("/inventory/42"))
```

## .NET

El cliente de .NET es el paquete `MockServerClient` de NuGet; su espacio de nombres es `MockServer.Client`, con los tipos de
petición y respuesta en `MockServer.Client.Models`:

```xml
<PackageReference Include="MockServerClient" Version="9.2.0" />
```

`new MockServerClient(host, port, contextPath, secure)` se conecta al servidor; el cliente es `IDisposable`, así que
`using var` lo libera al final del ámbito. Cada llamada tiene una forma `...Async` que devuelve un `Task`:

```csharp
await mockServer.VerifyAsync(
    HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"),
    VerificationTimes.ExactlyTimes(1)
);
```

`WithControlPlaneBasicAuthentication(user, password)` en el cliente envía un nombre de usuario y una contraseña a un plano de
control autenticado.

## Rust

El cliente de Rust es el crate `mockserver-client`. Usa el cliente bloqueante de `reqwest`, así que las pruebas no necesitan
un runtime asíncrono:

```toml
[dev-dependencies]
mockserver-client = "9.2.0"
```

`ClientBuilder::new(host, port)` configura la conexión, con `.secure(true)` para HTTPS y
`.control_plane_basic_authentication(user, password)` para un plano de control autenticado, y `.build()` devuelve el
`MockServerClient`. Cada llamada devuelve `mockserver_client::Result`, así que una prueba que devuelve un `Result` puede usar
`?` en todo momento:

```rust
#[test]
fn reads_the_stock_level() -> mockserver_client::Result<()> {
    let mock_server = ClientBuilder::new("localhost", 1080).build()?;
    mock_server.reset()?;
    // ... crea la expectativa, ejecuta el código bajo prueba, verifica ...
    Ok(())
}
```

## PHP

El cliente de PHP es el paquete `mock-server/mockserver-client` de Packagist, construido sobre Guzzle:

```sh
composer require --dev mock-server/mockserver-client:9.2.0
```

`new MockServerClient($host, $port, $contextPath, $secure, $guzzleOptions, $controlPlaneBearerToken)` se conecta al
servidor; todos los argumentos tienen un valor por defecto (`'localhost'`, `1080`, sin ruta de contexto, HTTP sin cifrar), y
los argumentos con nombre eligen los que necesitas. `withControlPlaneBasicAuthentication($user, $password)` envía un nombre
de usuario y una contraseña en lugar de un token:

```php
$mockServer = new MockServerClient(port: 1080, controlPlaneBearerToken: getenv('MOCK_SERVER_TOKEN'));
```

## Cómo se llama cada llamada

Las llamadas que tiene todo cliente, con el endpoint al que envía cada una. Los argumentos son un matcher de petición
construido con el builder de peticiones del cliente (`request` en la tabla) y, para una verificación, el número de veces.

| Qué | Java | JavaScript | Python | Ruby |
| --- | --- | --- | --- | --- |
| Crear una expectativa | `when(request).respond(response)` | `mockAnyResponse(expectation)` | `when(request).respond(response)` | `when(request).respond(response)` |
| Verificar peticiones | `verify(request, VerificationTimes.exactly(1))` | `verify(request, atLeast, atMost)` | `verify(request, VerificationTimes.exactly(1))` | `verify(request, times: VerificationTimes.exactly(1))` |
| Verificar un orden | `verify(request1, request2, ...)` | `verifySequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` | `verify_sequence(request1, request2, ...)` |
| Recuperar peticiones grabadas | `retrieveRecordedRequests(request)` | `retrieveRecordedRequests(request)` | `retrieve_recorded_requests(request)` | `retrieve_recorded_requests(request: request)` |
| Recuperar expectativas activas | `retrieveActiveExpectations(request)` | `retrieveActiveExpectations(request)` | `retrieve_active_expectations(request)` | `retrieve_active_expectations(request: request)` |
| Recuperar expectativas grabadas | `retrieveRecordedExpectations(request)` | `retrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(request)` | `retrieve_recorded_expectations(request: request)` |
| Recuperar el log | `retrieveLogMessages(request)` | `retrieveLogMessages(request)` | `retrieve_log_messages(request)` | `retrieve_log_messages(request: request)` |
| Borrar | `clear(request, ClearType.LOG)` | `clear(request, 'LOG')` | `clear(request, "LOG")` | `clear(request, type: 'LOG')` |
| Restablecer | `reset()` | `reset()` | `reset()` | `reset` |
| Escuchar en más puertos | `bind(port...)` | `bind([port, ...])` | `bind(port, ...)` | `bind(port, ...)` |

| Qué | Go | .NET | Rust | PHP |
| --- | --- | --- | --- | --- |
| Crear una expectativa | `When(request).Respond(response)` | `When(request).Respond(response)` | `when(request).respond(response)` | `when($request)->respond($response)` |
| Verificar peticiones | `Verify(request, ExactlyTimes(1))` | `Verify(request, VerificationTimes.ExactlyTimes(1))` | `verify(request, VerificationTimes::exactly(1))` | `verify($request, VerificationTimes::exactly(1))` |
| Verificar un orden | `VerifySequence(request1, request2, ...)` | `VerifySequence(request1, request2, ...)` | `verify_sequence(vec![request1, request2])` | `verifySequence($request1, $request2, ...)` |
| Recuperar peticiones grabadas | `RetrieveRecordedRequests(request)` | `RetrieveRecordedRequests(request)` | `retrieve_recorded_requests(Some(&request))` | `retrieveRecordedRequests($request)` |
| Recuperar expectativas activas | `RetrieveActiveExpectations(request)` | `RetrieveActiveExpectations(request)` | `retrieve_active_expectations(Some(&request))` | `retrieveActiveExpectations($request)` |
| Recuperar expectativas grabadas | `RetrieveRecordedExpectations(request)` | `RetrieveRecordedExpectations(request)` | `retrieve_recorded_expectations(Some(&request))` | `retrieveRecordedExpectations($request)` |
| Recuperar el log | `RetrieveLogMessages(request)` | `RetrieveLogMessages(request)` | `retrieve_log_messages(Some(&request))` | `retrieveLogMessages($request)` |
| Borrar | `Clear(request, mockserver.ClearLog)` | `Clear(request, "LOG")` | `clear(Some(&request), Some(ClearType::Log))` | `clear($request, 'LOG')` |
| Restablecer | `Reset()` | `Reset()` | `reset()` | `reset()` |
| Escuchar en más puertos | `Bind(port, ...)` | `Bind(port, ...)` | `bind(&[port])` | `bind($port, ...)` |

Las peticiones de la API REST que hay detrás, para el artículo 42 del escenario:

<!-- example-setup
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s http://localhost:1080/inventory/42
-->

```bash status=202
# verificar un orden: se pidió el artículo 42, y no se exige nada más antes ni después
curl -i -X PUT http://localhost:1080/mockserver/verifySequence -d '{
  "httpRequests": [ { "method": "GET", "path": "/inventory/42" } ]
}'
```

```bash
# recuperar las peticiones grabadas, las expectativas activas, las expectativas grabadas y el log
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS" -d '{ "path": "/inventory/42" }'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" -d '{ "path": "/inventory/42" }'
```

`retrieve` admite también `format=JAVA`, que devuelve las expectativas como código del cliente Java, y
`type=REQUEST_RESPONSES`, las peticiones con las respuestas que dio el servidor.

```bash
# borrar el log del artículo 42 y conservar su expectativa (type=EXPECTATIONS conserva el log, type=ALL borra ambos)
curl -i -X PUT "http://localhost:1080/mockserver/clear?type=LOG" -d '{ "path": "/inventory/42" }'

# escuchar también en un puerto más, uno libre; la respuesta lo nombra
curl -s -X PUT http://localhost:1080/mockserver/bind -d '{ "ports": [0] }'

# eliminar todas las expectativas y todo lo grabado
curl -i -X PUT http://localhost:1080/mockserver/reset
```

[Verificación](../../../guide/verification.md), [Borrar y restablecer](clearing-and-resetting.md) y la [Referencia de la API](api.md) cubren
cada petición con detalle. El servidor también sirve su descripción de la API, en OpenAPI 3, en
`GET /mockserver/openapi.yaml`:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n 1,3p
```
