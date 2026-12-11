# Testcontainers

<!-- languages:begin -->
[English](../../../guide/testcontainers.md) · [Русский](../../ru/guide/testcontainers.md) · [中文](../../zh/guide/testcontainers.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/testcontainers.md: 7546680dbc08 -->

[Testcontainers](https://testcontainers.com) permite que una ejecución de pruebas arranque su propio contenedor de
mock-server y lo elimine después, de modo que las pruebas no necesitan nada instalado ni en marcha de antemano salvo
Docker. Hay módulos para Java, JavaScript, Python, Ruby, Go, .NET, Rust y PHP. Cada uno arranca la imagen que indiques,
espera a que el servidor esté listo y te da su dirección y, en la mayoría de los lenguajes, un cliente ya apuntado a él.

```mermaid
sequenceDiagram
    accTitle: Un módulo de Testcontainers ejecuta mock-server para una ejecución de pruebas
    participant T as Tus pruebas
    participant TC as Módulo de Testcontainers
    participant D as Docker
    participant M as Contenedor de mock-server
    T->>TC: arrancar, con el nombre de la imagen
    TC->>D: crear y arrancar el contenedor
    TC->>M: PUT /mockserver/status, hasta 200
    TC-->>T: host, puerto mapeado, cliente
    T->>M: expectativas, el código bajo prueba, verificaciones
    T->>TC: parar
    TC->>D: eliminar el contenedor
```

Los ejemplos de esta página prueban un cliente de inventario: simulan `GET /inventory/42` en el contenedor y apuntan el
código bajo prueba a la dirección que da el módulo.

## Arrancar un contenedor en tus pruebas

Dale al módulo esta imagen, `quay.io/oxidestack/mock-server:9.2.1`. Con sus valores por defecto, los módulos arrancan
otra imagen.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.testcontainers.MockServerContainer;
import org.testcontainers.utility.DockerImageName;

class InventoryClientTest {

    @Test
    void readsTheStockLevel() {
        try (MockServerContainer mockServer = new MockServerContainer(
                DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
                    .asCompatibleSubstituteFor("mockserver/mockserver"))) {
            mockServer.start();

            MockServerClient client = mockServer.getClient();
            client
                .when(request().withPath("/inventory/42"))
                .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

            // apunta el cliente de inventario a mockServer.getEndpoint()
        }
    }
}
```

`asCompatibleSubstituteFor` indica al módulo que esta imagen puede sustituir a la que espera; sin ello, el módulo se
niega a arrancar.

**JavaScript**

```javascript
import { MockServerContainer } from '@mockserver/testcontainers';

const container = await MockServerContainer.start({
  image: 'quay.io/oxidestack/mock-server:9.2.1',
});

const mockServer = container.getClient();
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});

// apunta el cliente de inventario a container.getUrl()

await container.stop();
```

**Python**

```python
from mockserver import HttpRequest, HttpResponse
from testcontainers_mockserver import MockServerContainer

with MockServerContainer(image="quay.io/oxidestack/mock-server:9.2.1") as container:
    mock_server = container.get_client()
    mock_server.when(
        HttpRequest.request("/inventory/42")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}')
    )

    # apunta el cliente de inventario a container.get_url()
```

El contenedor se detiene cuando termina el bloque `with`.

**Ruby**

```ruby
require 'testcontainers/mockserver'

container = Testcontainers::MockServerContainer.new('quay.io/oxidestack/mock-server:9.2.1').start

container.client
  .when(MockServer::HttpRequest.request(path: '/inventory/42'))
  .respond(MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}'))

# apunta el cliente de inventario a container.endpoint

container.stop
```

`MockServerContainer.new(image).use { |c| ... }` detiene el contenedor cuando termina el bloque.

**Go**

```go
import (
    "context"
    "testing"

    mockserverclient "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    ctx := context.Background()

    ctr, err := mockserver.Run(ctx, "quay.io/oxidestack/mock-server:9.2.1")
    if err != nil {
        t.Fatal(err)
    }
    defer ctr.Terminate(ctx)

    client, err := ctr.Client(ctx)
    if err != nil {
        t.Fatal(err)
    }
    if _, err := client.When(mockserverclient.Request().Path("/inventory/42")).
        Respond(mockserverclient.Response().Body(`{"sku": "42", "inStock": 3}`)); err != nil {
        t.Fatal(err)
    }

    // apunta el cliente de inventario a the address from ctr.URL(ctx)
}
```

**.NET**

```csharp
using MockServer.Client.Models;
using Testcontainers.MockServer;

await using var container = new MockServerBuilder()
    .WithImage("quay.io/oxidestack/mock-server:9.2.1")
    .Build();
await container.StartAsync();

container.GetClient()
    .When(HttpRequest.Request().WithPath("/inventory/42"))
    .Respond(HttpResponse.Response().WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

// apunta el cliente de inventario a container.GetUrl()
```

El paquete es `MockServer.Testcontainers`; su espacio de nombres es `Testcontainers.MockServer`.

**Rust**

```rust
use mockserver_client::{HttpRequest, HttpResponse};
use testcontainers::runners::SyncRunner;
use testcontainers::ImageExt;
use testcontainers_mockserver::MockServer;

#[test]
fn reads_the_stock_level() {
    let container = MockServer::default()
        .with_name("quay.io/oxidestack/mock-server")
        .with_tag("9.2.1")
        .start()
        .unwrap();

    let client = testcontainers_mockserver::client(&container).unwrap();
    client
        .when(HttpRequest::new().path("/inventory/42"))
        .respond(HttpResponse::new().body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // apunta el cliente de inventario a testcontainers_mockserver::base_url(&container)
}
```

El módulo fija el nombre de la imagen, así que `with_name` y `with_tag` de `ImageExt` de testcontainers reemplazan
ambos. El contenedor se detiene cuando se descarta (drop).

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testcontainers\MockServerContainer;

$container = (new MockServerContainer('quay.io/oxidestack/mock-server:9.2.1'))->start();

$container->getMockServerClient()
    ->when(HttpRequest::request()->path('/inventory/42'))
    ->respond(HttpResponse::response()->body('{"sku": "42", "inStock": 3}'));

// apunta el cliente de inventario a $container->getEndpoint()

$container->stop();
```

El cliente es `getMockServerClient()`: Testcontainers para PHP ya usa `getClient()` para el cliente de Docker.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Sin un módulo, arranca la imagen con el contenedor genérico de tu lenguaje y espera hasta que esta petición responda
`200` ([Esperar hasta que el servidor esté listo](#esperar-hasta-que-el-servidor-esté-listo)).

<!-- /tabs -->

## Un contenedor para toda la ejecución

Arrancar un contenedor tarda mucho más que reiniciar un servidor. Arranca uno al empezar la ejecución, compártelo entre
las clases o archivos de prueba y reinícialo antes de cada prueba con el `reset()` del cliente
([Compatibilidad de clientes](../../../guide/client-compatibility.md) muestra el patrón en cada lenguaje). [Pruebas rápidas](../../../guide/fast-tests.md)
añade la reutilización del contenedor entre ejecuciones y los límites de memoria.

## Fijar la versión de la imagen

Un módulo con su valor por defecto elige una etiqueta a partir de la versión de la biblioteca cliente con la que se
construyó, para que servidor y cliente coincidan. Con esta imagen, indica tú la etiqueta:

- `quay.io/oxidestack/mock-server:9.2.1`, la versión candidata que documentan estas páginas;
- `quay.io/oxidestack/mock-server:mockserver-<version>` para una versión publicada: cada versión lleva también la
  etiqueta `mockserver-<version>` que derivan los módulos, de modo que la versión de tu cliente nombra la imagen
  correspondiente ([Instalación](installation.md)).

## Esperar hasta que el servidor esté listo

Todos los módulos esperan por sí mismos. Cuando arrancas la imagen con un contenedor genérico, espera a una de dos
señales:

- **El endpoint de estado**, el más robusto: `PUT /mockserver/status` responde `200` en cuanto el servidor acepta
  peticiones. La comprobación de salud de la propia imagen se lo pregunta.
- **La línea de arranque** que el servidor registra con `INFO` una vez que ha enlazado sus puertos. Dice
  `started on port: 1080` para un puerto y `started on ports: [1080, 1090]` para varios:

```text
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on port: 1080
2026-12-01T22:07:27.163426Z  INFO mock_server::server: port=1080 started on ports: [1080, 1090]
```

Busca `started on port`, sin los dos puntos, para que la espera siga funcionando cuando se añada un segundo puerto:

```java
new GenericContainer<>("quay.io/oxidestack/mock-server:9.2.1")
    .withExposedPorts(1080)
    .waitingFor(Wait.forLogMessage(".*started on port.*", 1));
```

Con `MOCKSERVER_LOG_LEVEL=WARN` o superior la línea no se registra, y una espera sobre ella agota el tiempo; el endpoint
de estado responde con cualquier nivel de registro.

## Referencia de módulos

| Lenguaje | Paquete | Cómo añadirlo | Requiere |
| --- | --- | --- | --- |
| [Java](#java) | `org.mock-server:mockserver-testcontainers` | Maven o Gradle, abajo | Java 17 |
| [JavaScript](#javascript) | `@mockserver/testcontainers` (npm) | `npm install --save-dev @mockserver/testcontainers` | Node.js 20 o 22 y posteriores |
| [Python](#python) | `testcontainers-mockserver` (PyPI) | `pip install testcontainers-mockserver` | Python 3.9, testcontainers 4.0 |
| [Ruby](#ruby) | `testcontainers-mockserver` (RubyGems) | `gem "testcontainers-mockserver", group: :test` | Ruby 3.0 |
| [Go](#go) | `github.com/mock-server/mockserver-monorepo/mockserver-testcontainers/go/v9` | `go get` de esa ruta | Go 1.25 |
| [.NET](#net) | `MockServer.Testcontainers` (NuGet) | `dotnet add package MockServer.Testcontainers` | .NET 8 |
| [Rust](#rust) | `testcontainers-mockserver` (crates.io) | `cargo add --dev testcontainers-mockserver testcontainers --features testcontainers/blocking` | Rust 1.70, testcontainers 0.23 |
| [PHP](#php) | `mock-server/mockserver-testcontainers` (Packagist) | `composer require --dev mock-server/mockserver-testcontainers` | PHP 8.1 |

Cada módulo trae consigo también la biblioteca cliente de ese lenguaje. De ellos, las pruebas de integración propias del
módulo Java se ejecutan contra esta imagen en la CI de este proyecto ([Compatibilidad de clientes](../../../guide/client-compatibility.md)).

### Java

```xml
<dependency>
    <groupId>org.mock-server</groupId>
    <artifactId>mockserver-testcontainers</artifactId>
    <version>9.2.0</version>
    <scope>test</scope>
</dependency>
```

En Gradle, `testImplementation 'org.mock-server:mockserver-testcontainers:9.2.0'`. El módulo trae Testcontainers y el
cliente Java.

| Método | Qué hace |
| --- | --- |
| `getClient()` | un `MockServerClient` apuntado al contenedor, creado una vez y cerrado con él |
| `getEndpoint()`, `getSecureEndpoint()` | las URL base HTTP y HTTPS, ambas en el mismo puerto |
| `getServerPort()` | el puerto mapeado |
| `withServerPort(int)` | el puerto en el que escucha el servidor dentro del contenedor |
| `withLogLevel(String)` | el nivel de registro, como `DEBUG` |
| `withProperty(key, value)`, `withProperties(Map)` | cualquier ajuste, por el nombre de su variable de entorno (`MOCKSERVER_MAX_EXPECTATIONS`) |
| `withInitializationJson(String)` | copia un archivo de expectativas del host al contenedor y lo carga al arrancar |
| `withDnsPort(int)` | activa la simulación de DNS y expone su puerto por UDP |
| `withHttp3(int)` | activa HTTP/3 y expone su puerto por UDP |
| `withTransparentProxy()` | activa el proxy transparente y añade la capacidad `NET_ADMIN`; las reglas de redirección las defines tú |

Para llegar a otros contenedores, como un broker de mensajes, usa los propios `withNetwork` y `withNetworkAliases` de
Testcontainers.

Testcontainers también tiene su propio módulo, `org.testcontainers:testcontainers-mockserver`, con la clase
`org.testcontainers.mockserver.MockServerContainer`: un puerto, sin ayudantes y sin cliente propio. La suite de
conformidad Java de este proyecto lo ejecuta contra esta imagen, con el mismo nombre de imagen y
`asCompatibleSubstituteFor`:

```java
MockServerContainer container = new MockServerContainer(
    DockerImageName.parse("quay.io/oxidestack/mock-server:9.2.1")
        .asCompatibleSubstituteFor("mockserver/mockserver"));
container.start();
MockServerClient client = new MockServerClient(container.getHost(), container.getServerPort());
```

### JavaScript

`MockServerContainer.start(options)` admite `image`, `serverPort` y `env`, un mapa de las variables de entorno del
servidor. El contenedor arrancado da `getUrl()` (también `getEndpoint()`), `getSecureEndpoint()`, `getHost()`,
`getPort()`, `getClient()`, el cliente de Node apuntado a él, y `stop()`. Se incluyen tipos para TypeScript.

### Python

`MockServerContainer(image=...)` funciona como gestor de contexto. Da `get_url()`, `get_secure_url()`, `get_host()`,
`get_port()` y `get_client()`, el cliente de Python apuntado a él.

| Método | Qué hace |
| --- | --- |
| `with_server_port(port)` | el puerto en el que escucha el servidor dentro del contenedor |
| `with_log_level(level)` | establece `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | establece cualquiera de las variables de entorno del servidor |
| `with_initialization_json(path)` | carga expectativas al arrancar desde un archivo en esa ruta dentro del contenedor, que tú montas o copias allí |

### Ruby

`Testcontainers::MockServerContainer.new(image)` da `client`, `endpoint`, `secure_endpoint`, `host` y `server_port`;
`stop` también cierra el cliente.

| Método | Qué hace |
| --- | --- |
| `with_server_port(port)` | el puerto en el que escucha el servidor dentro del contenedor |
| `with_log_level(level)` | establece `MOCKSERVER_LOG_LEVEL` |
| `with_property(key, value)` | establece cualquiera de las variables de entorno del servidor |
| `with_initialization_json(path)` | monta un archivo de expectativas del host y lo carga al arrancar |

### Go

`mockserver.Run(ctx, image, opts...)` toma la imagen y las opciones `ContainerCustomizer` de Testcontainers, y devuelve el
control cuando `/mockserver/status` responde `200`. El contenedor da `URL(ctx)`, `ServerPort(ctx)` y `Client(ctx)`, el
cliente de Go apuntado a él; `Terminate(ctx)` lo elimina.

### .NET

`MockServerBuilder` construye el contenedor; el contenedor arrancado da `GetUrl()`, `GetSecureUrl()`,
`GetConnectionString()` (`host:port`), `GetMappedPort()` y `GetClient()`, el cliente de .NET apuntado a él.

| Método | Qué hace |
| --- | --- |
| `WithImage(string)` | la imagen: la de este servidor, como arriba |
| `WithLogLevel(string)` | el nivel de registro |
| `WithMockServerProperty(key, value)` | cualquier ajuste, como variable de entorno |
| `WithPortBinding(hostPort, containerPort)` | un puerto fijo del host en lugar de uno aleatorio |

### Rust

`MockServer::default()`, arrancado con el `SyncRunner` de testcontainers o, en pruebas con Tokio, con su `AsyncRunner`.
`testcontainers_mockserver::base_url(&container)` y `client(&container)` dan la dirección y un cliente; `async_base_url` y
`async_client` son sus formas asíncronas.

| Método | Qué hace |
| --- | --- |
| `with_name(name)`, `with_tag(tag)` | la imagen: la de este servidor, como arriba (de `ImageExt`) |
| `with_env(key, value)` | establece cualquiera de las variables de entorno del servidor |
| `with_server_port(port)` | el puerto en el que escucha el servidor dentro del contenedor |

### PHP

`new MockServerContainer($image)` da, una vez arrancado, `getEndpoint()`, `getSecureEndpoint()`, `getServerPort()` y
`getMockServerClient()`. Los métodos del propio `GenericContainer` de Testcontainers (`withNetwork`, `withEnvironment` y
los demás) también están disponibles.

| Método | Qué hace |
| --- | --- |
| `withServerPort(int)` | el puerto en el que escucha el servidor dentro del contenedor |
| `withLogLevel(string)` | establece `MOCKSERVER_LOG_LEVEL` |
| `withMockServerProperty(key, value)` | cualquier ajuste, por el nombre de su variable de entorno |
| `withInitializationJson(path)` | copia un archivo de expectativas del host al contenedor y lo carga al arrancar |
