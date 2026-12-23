# Compatibilidad con clientes

<!-- languages:begin -->
[English](../../../guide/client-compatibility.md) · [Русский](../../ru/guide/client-compatibility.md) · [中文](../../zh/guide/client-compatibility.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/client-compatibility.md: 93ce5ee22bf2 -->

mock-server responde a la API REST que hablan las bibliotecas cliente de MockServer, así que un conjunto de pruebas
conserva su cliente al migrar. Esta página dice contra qué clientes y versiones ejecuta el CI de este proyecto este
servidor, cómo se contrasta la propia API con la de MockServer y cómo conectar un cliente al framework de pruebas de
cada lenguaje para que cada prueba empiece con un servidor limpio.

## Probado contra este servidor

Estas pruebas se ejecutan con cada cambio de este repositorio, contra el servidor construido a partir de ese cambio:

| Cliente | Versión | Qué se ejecuta | Contra |
| --- | --- | --- | --- |
| Cliente Java de MockServer, `org.mock-server:mockserver-client-java` | 9.4.1 | el conjunto de conformidad Java de este proyecto (expectativas, coincidencia, acciones, verificación, borrado, inicialización), cada aserción hecha también contra la imagen de MockServer 9.4.1, mediante el módulo de Testcontainers `org.testcontainers:testcontainers-mockserver` 2.0.5 | la imagen, en amd64 y en arm64 |
| Módulo de Testcontainers de MockServer, `org.mock-server:mockserver-testcontainers` | 9.4.1 | las pruebas de integración del propio módulo, sin modificar, con esta imagen en lugar de la de MockServer | la imagen, en amd64 y en arm64 |
| Cliente Java de MockServer, mediante los propios conjuntos de pruebas de MockServer | 9.4.1 | las pruebas de integración de caja negra de MockServer 9.4.1, sin modificar | el binario |
| Regla de JUnit 4, extensión de JUnit 5, listener de pruebas de Spring y starter de Spring Boot de MockServer | 9.4.1 | las pruebas propias de esos módulos, sin modificar, con el [lanzador Java](running.md#el-lanzador-java) en lugar de `mockserver-netty` | el binario |

La API bajo los clientes se contrasta directamente con la de MockServer: cada compilación reproduce escenarios grabados
contra la imagen de MockServer 9.4.1, fijada por digest, y compara las respuestas de este servidor con las grabadas. Un
cliente de cualquier lenguaje que envíe esas peticiones recibe esas respuestas.

### Las versiones de los clientes

Un segundo conjunto de ejecuciones lleva cada biblioteca cliente y cada módulo de Testcontainers, en varias versiones,
por un escenario pequeño: reiniciar el servidor, crear una expectativa, enviar una petición que coincida con el cliente
HTTP propio del lenguaje, verificarla, borrar la expectativa y reiniciar de nuevo. El escenario se ejecuta contra la
imagen de este proyecto y, como control, contra la imagen de MockServer 9.4.1, cada una en un contenedor nuevo, en un
runner amd64 alojado por GitHub
([`tools/clients/`](../../../../tools/clients/README.md); el workflow es `.github/workflows/clients.yml`, que se lanza a
mano y cada semana). Cada celda se lee `esta imagen / imagen de MockServer`: `pass` significa que el escenario se
completó, `fail` que no, y un guion que el cliente no tiene versión de esa línea.

| Cliente | 5.x | 9.1.0 | 9.2.0 | 9.3.0 | 9.4.0 | 9.4.1 |
| --- | --- | --- | --- | --- | --- | --- |
| Cliente Java, `mockserver-client-java` | 5.15.0: fail / fail | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| Cliente Java con [`reportedVersion`](configuration.md#versión-informada), `MOCKSERVER_REPORTED_VERSION` igual a la versión del cliente | 5.15.0: pass / fail | pass / fail | pass / fail | pass / fail | — | pass / pass |
| `mockserver-testcontainers` | — | fail / fail | fail / fail | fail / fail | pass / pass | pass / pass |
| Módulo de Testcontainers 1.x, `org.testcontainers:mockserver` 1.21.4 | — | — | — | — | pass / pass | — |
| Módulo de Testcontainers 2.x, `org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | — | — | — | pass / pass |
| JavaScript / Node, `mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Python, `mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby, `mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass | pass / pass | pass / pass |

Los dos módulos de Testcontainers del propio Testcontainers arrancan el contenedor y aquí los maneja el cliente Java
9.4.1. Medido el 23 de diciembre de 2026 con una ejecución del workflow `Clients`, 51281188061, para todas las celdas.

La fila con `reportedVersion` ejecuta los mismos clientes Java contra esta imagen con el ajuste igual a la versión del propio
cliente: cada uno pasa (`pass`), mientras que la imagen de MockServer, que no tiene ese ajuste, los rechaza (`fail`), salvo el cliente 9.4.1, cuyas versiones mayor y menor coinciden con las del servidor: 9.4.0 aquí, 9.4.1 en la imagen de MockServer.

En cada celda en la que la imagen de MockServer pasa, esta imagen pasa. Cada `fail` lo es también del control, así que
ninguno es una diferencia entre los dos servidores:

- **El cliente Java comprueba la versión del servidor.** El cliente 5.15.0, 9.1.0, 9.2.0 y 9.3.0, y el módulo
  `mockserver-testcontainers` de las mismas versiones, rechazan un servidor de otra versión mayor y menor con
  `Client version "…" major and minor versions do not match server version "9.4.0"`. La propia imagen de MockServer 9.4.1
  responde lo mismo, con 9.4.1. Esta imagen informa 9.4.0 hasta el lanzamiento 9.4.1 propio de este proyecto y rechaza a los mismos clientes. Un conjunto de pruebas que fije
  otra versión del cliente, como 5.15.0, necesita un cliente 9.4 correspondiente o fijar
  [`reportedVersion`](configuration.md#versión-informada) (`MOCKSERVER_REPORTED_VERSION=5.15.0`) en esta imagen, algo que
  la imagen de MockServer no puede hacer ([Migrar desde MockServer](migrating.md#cambiar-la-imagen)).

Los demás clientes envían la misma API REST y no comprueban la versión; [`docs/divergences.md`](../../../divergences.md)
enumera todas las diferencias conocidas en las respuestas del servidor, sea cual sea el cliente que envíe la petición.
Una celda demuestra que las llamadas del escenario (reinicio, expectativa, petición, verificación, borrado) funcionan, no
todas las llamadas del cliente; las comprobaciones de la primera tabla y los escenarios grabados cubren la API con más
amplitud.

```mermaid
flowchart TD
    accTitle: Contra qué ejecuta el CI cada comprobación de mock-server
    J[Cliente Java 9.4.1] --> C[Conjunto de conformidad]
    T[mockserver-testcontainers 9.4.1] --> I[Sus propias pruebas de integración]
    C --> IMG[La imagen, amd64 y arm64]
    I --> IMG
    U[Pruebas de integración de MockServer 9.4.1] --> BIN[El binario]
    L[Módulos de JUnit y Spring 9.4.1 sobre el lanzador Java] --> BIN
    S[Escenarios grabados de la imagen 9.4.1 de MockServer] --> BIN
```

## Versiones

Un cliente de la versión 9.4.0 o 9.4.1 coincide con el servidor: la versión que nombra la de este servidor, o el parche siguiente. El cliente Java
rechaza cualquier otra versión mayor y menor ([las versiones de los clientes](#las-versiones-de-los-clientes)); los
demás clientes no lo comprueban. Las integraciones de pruebas de Java necesitan Java 17 y el espacio de nombres
`jakarta`, es decir, Spring Boot 3 o posterior ([versiones de Spring Boot](running.md#versiones-de-spring-boot)). Dónde
obtener cada cliente está en [Clientes](clients.md).

## Un servidor limpio para cada prueba

El patrón es el mismo en todos los lenguajes: un servidor para toda la ejecución y un reinicio antes de cada prueba, de
modo que las expectativas de una prueba nunca respondan a las peticiones de otra y sus peticiones nunca cuenten en las
verificaciones de otra. Cada ejemplo de abajo prueba un cliente de inventario: configura `GET /inventory/42`, ejecuta el
código bajo prueba y verifica la llamada. El servidor está en `localhost:1080` ([Ejecutar el servidor](running.md) lo
arranca).

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.junit.jupiter.api.Test;
import org.mockserver.client.MockServerClient;
import org.mockserver.junit.jupiter.MockServerSettings;
import org.mockserver.verify.VerificationTimes;

@MockServerSettings(ports = {1080}, resetBeforeEach = true)
class InventoryClientTest {

    @Test
    void readsTheStockLevel(MockServerClient mockServer) {
        mockServer
            .when(request().withMethod("GET").withPath("/inventory/42"))
            .respond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // ejecuta el cliente de inventario contra http://localhost:1080

        mockServer.verify(request().withPath("/inventory/42"), VerificationTimes.exactly(1));
    }
}
```

La extensión de JUnit 5 arranca el servidor y lo reinicia antes de cada prueba
([extensión de JUnit 5](running.md#ejecutar-con-una-extensión-de-pruebas-de-junit-5)); con Testcontainers, llama en su
lugar a `mockServer.reset()` en un método `@BeforeEach`.

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

describe('inventory client', () => {
  it('reads the stock level', async () => {
    await using mockServer = mockServerClient('localhost', 1080);

    await mockServer.mockSimpleResponse('/inventory/42', { sku: '42', inStock: 3 }, 200);

    // ejecuta el cliente de inventario contra http://localhost:1080

    await mockServer.verify({ path: '/inventory/42' }, 1, 1);
  });
});
```

El cliente es desechable (disposable): al final del ámbito, `await using` reinicia el servidor y cierra los WebSockets
que abrieron los callbacks, de modo que el proceso de pruebas pueda terminar. Necesita Node.js 20 o TypeScript 5.2 o
posterior; en otro caso, llama a `mockServer.reset()` en un hook `afterEach`, que hace lo mismo. `mockServer.close()`
cierra los WebSockets sin reiniciar.

**Python**

```python
# conftest.py
import pytest
from mockserver import MockServerClient


@pytest.fixture()
def mock_server():
    with MockServerClient("localhost", 1080) as client:
        client.reset()
        yield client
        client.reset()
```

```python
# test_inventory.py
from mockserver import HttpRequest, HttpResponse, VerificationTimes


def test_reads_the_stock_level(mock_server):
    mock_server.when(
        HttpRequest.request("/inventory/42").with_method("GET")
    ).respond(
        HttpResponse.response('{"sku": "42", "inStock": 3}', status_code=200)
    )

    # ejecuta el cliente de inventario contra http://localhost:1080

    mock_server.verify(HttpRequest.request("/inventory/42"), VerificationTimes.exactly(1))
```

**Ruby**

```ruby
# spec/spec_helper.rb
require 'mockserver/rspec'
```

```ruby
# spec/inventory_client_spec.rb
RSpec.describe InventoryClient, :mockserver do
  it 'reads the stock level' do
    mockserver.when(
      MockServer::HttpRequest.request(path: '/inventory/42').with_method('GET')
    ).respond(
      MockServer::HttpResponse.response(body: '{"sku": "42", "inStock": 3}', status_code: 200)
    )

    # ejecuta el cliente de inventario contra http://localhost:1080

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/inventory/42'),
      times: MockServer::VerificationTimes.exactly(1)
    )
  end
end
```

Un grupo de ejemplos etiquetado `:mockserver` recibe un cliente `mockserver`, reiniciado antes y después de cada
ejemplo. Se conecta a `127.0.0.1:1080`; las variables de entorno `MOCKSERVER_HOST` y `MOCKSERVER_PORT`, o un `let`
`mockserver_host` o `mockserver_port`, lo cambian.

**Go**

```go
package inventory_test

import (
    "testing"

    mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func TestReadsTheStockLevel(t *testing.T) {
    client := mockserver.NewMockServerT(t, "localhost", 1080)

    if _, err := client.When(
        mockserver.Request().Method("GET").Path("/inventory/42"),
    ).Respond(
        mockserver.Response().StatusCode(200).Body(`{"sku": "42", "inStock": 3}`),
    ); err != nil {
        t.Fatal(err)
    }

    // ejecuta el cliente de inventario contra http://localhost:1080

    if err := client.Verify(mockserver.Request().Path("/inventory/42"), mockserver.ExactlyTimes(1)); err != nil {
        t.Fatal(err)
    }
}
```

`NewMockServerT` registra un `t.Cleanup` que reinicia el servidor cuando terminan la prueba y sus subpruebas;
`MockServerT(t, client)` hace lo mismo con un cliente que ya tengas.

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;
using Xunit;

public class InventoryClientTests : IAsyncLifetime
{
    private readonly MockServerClient mockServer = new("localhost", 1080);

    public Task InitializeAsync() => mockServer.ResetAsync();

    public async Task DisposeAsync()
    {
        await mockServer.ResetAsync();
        mockServer.Dispose();
    }

    [Fact]
    public async Task ReadsTheStockLevel()
    {
        mockServer
            .When(HttpRequest.Request().WithMethod("GET").WithPath("/inventory/42"))
            .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"sku\": \"42\", \"inStock\": 3}"));

        // ejecuta el cliente de inventario contra http://localhost:1080

        await mockServer.VerifyAsync(
            HttpRequest.Request().WithPath("/inventory/42"),
            VerificationTimes.ExactlyTimes(1));
    }
}
```

xUnit crea una instancia nueva de la clase para cada prueba, así que `InitializeAsync` reinicia el servidor antes de
cada una.

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

#[test]
fn reads_the_stock_level() {
    let client = ClientBuilder::new("localhost", 1080).build().unwrap();
    client.reset().unwrap();

    client
        .when(HttpRequest::new().method("GET").path("/inventory/42"))
        .respond(HttpResponse::new().status_code(200).body(r#"{"sku": "42", "inStock": 3}"#))
        .unwrap();

    // ejecuta el cliente de inventario contra http://localhost:1080

    client
        .verify(HttpRequest::new().path("/inventory/42"), VerificationTimes::exactly(1))
        .unwrap();
}
```

El cliente de Rust no tiene un fixture propio: reinicia al comienzo de cada prueba. Con un contenedor por prueba, la
función `testcontainers_mockserver::client(&container)` del módulo de Testcontainers da un cliente apuntado a él
([Testcontainers](testcontainers.md#rust)).

**PHP**

```php
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\Testing\MockServerTestTrait;
use MockServer\VerificationTimes;
use PHPUnit\Framework\TestCase;

final class InventoryClientTest extends TestCase
{
    use MockServerTestTrait;

    protected function setUp(): void
    {
        $this->setUpMockServer();
    }

    protected function tearDown(): void
    {
        $this->tearDownMockServer();
    }

    public function testReadsTheStockLevel(): void
    {
        $this->mockServer
            ->when(HttpRequest::request()->method('GET')->path('/inventory/42'))
            ->respond(HttpResponse::response()->statusCode(200)->body('{"sku": "42", "inStock": 3}'));

        // ejecuta el cliente de inventario contra http://localhost:1080

        $this->mockServer->verify(HttpRequest::request()->path('/inventory/42'), VerificationTimes::exactly(1));
    }
}
```

El trait conecta `$this->mockServer` con el servidor que nombra la variable de entorno `MOCKSERVER_URL`, por ejemplo
`http://localhost:1080`, y lo reinicia en `setUpMockServer()` y `tearDownMockServer()`.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Sin cliente, un arnés de pruebas envía esta petición antes de cada prueba.

<!-- /tabs -->
