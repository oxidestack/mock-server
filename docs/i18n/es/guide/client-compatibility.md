# Compatibilidad con clientes

<!-- languages:begin -->
[English](../../../guide/client-compatibility.md) · [Русский](../../ru/guide/client-compatibility.md) · [中文](../../zh/guide/client-compatibility.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/client-compatibility.md: 279a20353995 -->

mock-server responde a la API REST que hablan las bibliotecas cliente de MockServer, así que un conjunto de pruebas conserva su cliente al migrar. Esta página dice contra qué clientes y versiones ejecuta el CI de este proyecto el servidor, cómo se ajusta la propia API a la de MockServer y cómo conectar un cliente al marco de pruebas de cada lenguaje para que cada prueba empiece con un servidor limpio.

## Probado contra este servidor

Estas comprobaciones se ejecutan en cada cambio de este repositorio, contra el servidor construido a partir de ese cambio:

| Cliente | Versión | Qué se ejecuta | Contra |
| --- | --- | --- | --- |
| Cliente Java de MockServer, `org.mock-server:mockserver-client-java` | 9.2.0 | la suite de conformidad en Java de este proyecto (expectativas, coincidencia, acciones, verificación, borrado, inicialización), con cada aserción hecha también contra la imagen de MockServer 9.2.0, mediante el módulo de Testcontainers `org.testcontainers:testcontainers-mockserver` 2.0.5 | la imagen, en amd64 y arm64 |
| Módulo de Testcontainers de MockServer, `org.mock-server:mockserver-testcontainers` | 9.2.0 | las pruebas de integración del propio módulo, sin modificar, con esta imagen en lugar de la de MockServer | la imagen, en amd64 y arm64 |
| Cliente Java de MockServer, mediante las propias suites de pruebas de MockServer | 9.2.0 | las pruebas de integración de caja negra de MockServer 9.2.0, sin modificar | el binario |
| La regla JUnit 4, la extensión JUnit 5, el listener de pruebas de Spring y el starter de Spring Boot de MockServer | 9.2.0 | las pruebas propias de esos módulos, sin modificar, con el [lanzador Java](../../../guide/running.md#the-java-launcher) en lugar de `mockserver-netty` | el binario |

La API bajo los clientes se ajusta directamente a la de MockServer: cada compilación reproduce escenarios grabados contra la imagen de MockServer 9.2.0, fijada por digest, y compara las respuestas de este servidor con las grabadas. Un cliente en cualquier lenguaje que envíe esas peticiones recibe esas respuestas.

### Versiones de cliente

Un segundo conjunto de ejecuciones lleva cada biblioteca cliente y cada módulo de Testcontainers, en varias versiones, por un escenario pequeño: reiniciar el servidor, crear una expectativa, enviar una petición que coincida con el cliente HTTP propio del lenguaje, verificarla, borrar la expectativa y reiniciar de nuevo. El escenario se ejecuta contra la imagen de este proyecto y, como control, contra la imagen de MockServer 9.2.0, cada una en un contenedor nuevo, en un runner amd64 alojado por GitHub ([`tools/clients/`](../../../../tools/clients/README.md); el workflow es `.github/workflows/clients.yml`, que se lanza a mano y cada semana). Cada celda se lee `esta imagen / imagen de MockServer`: `pass` significa que el escenario se completó, `fail` que no, y un guion que el cliente no tiene versión de esa línea.

| Cliente | 5.x | 9.1.0 | 9.2.0 | 9.4.1 |
| --- | --- | --- | --- | --- |
| Cliente Java, `mockserver-client-java` | 5.15.0: fail / fail | fail / fail | pass / pass | fail / fail |
| `mockserver-testcontainers` | — | fail / fail | pass / pass | fail / fail |
| Módulo Testcontainers 1.x, `org.testcontainers:mockserver` 1.21.4 | — | — | pass / pass | — |
| Módulo Testcontainers 2.x, `org.testcontainers:testcontainers-mockserver` 2.0.5 | — | — | pass / pass | — |
| JavaScript / Node, `mockserver-client` | 5.15.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Python, `mockserver-client` | 5.16.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Ruby, `mockserver-client` | 5.3.0: pass / pass | pass / pass | pass / pass | pass / pass |
| Go | — | pass / pass | pass / pass | pass / pass |
| .NET | — | pass / pass | pass / pass | pass / pass |
| PHP | — | pass / pass | pass / pass | pass / pass |
| Rust | — | pass / pass | pass / pass | pass / pass |

Los dos módulos del propio Testcontainers arrancan el contenedor y aquí los maneja el cliente Java 9.2.0. Medido el 10 y el 11 de diciembre de 2026 por ejecuciones del workflow `Clients`: 48647189623 para todas las celdas y, tras corregir los fallos de los propios escenarios, 48695533906 (Ruby 5.3.0), 48695912641 (los módulos Testcontainers 1.x y 2.x) y 48703850227 (`mockserver-testcontainers` 9.2.0).

En cada celda en la que la imagen de MockServer pasa, esta imagen pasa. Cada `fail` es también un `fail` del control, así que ninguno es una diferencia entre los dos servidores:

- **El cliente Java comprueba la versión del servidor.** Los clientes 5.15.0, 9.1.0 y 9.4.1, y el módulo `mockserver-testcontainers` de las mismas versiones, rechazan un servidor de otra versión mayor y menor con `Client version "…" major and minor versions do not match server version "9.2.0"`. La imagen de MockServer 9.2.0 responde lo mismo, y esta también: informa de la versión 9.2.0, igual que la imagen a la que sustituye. Una suite que fije otra versión del cliente, como la 5.15.0, necesita el cliente 9.2.0 correspondiente o una imagen de servidor de su línea.

Los demás clientes envían la misma API REST y no comprueban la versión; [`docs/divergences.md`](../../../divergences.md) enumera todas las diferencias conocidas en las respuestas del servidor, sea cual sea el cliente que envíe la petición. Una celda demuestra que las llamadas del escenario (reinicio, expectativa, petición, verificación, borrado) funcionan, no todas las llamadas del cliente; las comprobaciones de la primera tabla y los escenarios grabados cubren la API con más amplitud.

```mermaid
flowchart TD
    accTitle: Qué ejecuta contra mock-server cada comprobación del CI
    J[Cliente Java 9.2.0] --> C[Suite de conformidad]
    T[mockserver-testcontainers 9.2.0] --> I[Sus propias pruebas de integración]
    C --> IMG[La imagen, amd64 y arm64]
    I --> IMG
    U[Pruebas de integración de MockServer 9.2.0] --> BIN[El binario]
    L[Módulos JUnit y Spring 9.2.0 sobre el lanzador Java] --> BIN
    S[Escenarios grabados de la imagen de MockServer 9.2.0] --> BIN
```

## Versiones

Un cliente de la versión 9.2.0 coincide con el servidor: la versión que nombra la de este servidor. El cliente Java rechaza cualquier otra versión mayor y menor ([versiones de cliente](#versiones-de-cliente)); los demás clientes no lo comprueban. Las integraciones de pruebas Java necesitan Java 17 y el espacio de nombres `jakarta`, es decir, Spring Boot 3 o posterior ([versiones de Spring Boot](../../../guide/running.md#spring-boot-versions)). Dónde conseguir cada cliente está en [Clientes](../../../guide/clients.md).

## Un servidor limpio para cada prueba

El patrón es el mismo en todos los lenguajes: un servidor para toda la ejecución y un reinicio antes de cada prueba, de modo que las expectativas de una prueba nunca respondan a las peticiones de otra y sus peticiones no cuenten en las verificaciones de otra. Cada ejemplo de abajo prueba un cliente de inventario: configura `GET /inventory/42`, ejecuta el código bajo prueba y verifica la llamada. El servidor está en `localhost:1080` ([Ejecutar el servidor](../../../guide/running.md) lo arranca).

<!-- tabs -->

**Java**

```

## Versions

A client of version 9.2.0 matches the server: the release this server's version names. The Java client refuses any other
major and minor version ([the client versions](#the-client-versions)); the other clients do not check. The Java test integrations
need Java 17 and the `jakarta` namespace, which means Spring Boot 3 or later
([Spring Boot versions](running.md#spring-boot-versions)). Where to get each client is on [Clients](clients.md).

## A clean server for every test

The pattern is the same in every language: one server for the whole run, and a reset before each test, so that one
test's expectations never answer another's requests and its requests never count in another's verifications. Each
example below tests an inventory client: it sets up `GET /inventory/42`, runs the code under test, and verifies the
call. The server is on `localhost:1080` ([Running the server](running.md) starts it).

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

        // run the inventory client against http://localhost:1080

        mockServer.verify(request().withPath("/inventory/42"), VerificationTimes.exactly(1));
    }
}
```

La extensión JUnit 5 arranca el servidor y lo reinicia antes de cada prueba ([extensión JUnit 5](../../../guide/running.md#running-via-a-junit-5-test-extension)); con Testcontainers, llame en su lugar a `mockServer.reset()` en un método `@BeforeEach`.

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

describe('inventory client', () => {
  it('reads the stock level', async () => {
    await using mockServer = mockServerClient('localhost', 1080);

    await mockServer.mockSimpleResponse('/inventory/42', { sku: '42', inStock: 3 }, 200);

    // run the inventory client against http://localhost:1080

    await mockServer.verify({ path: '/inventory/42' }, 1, 1);
  });
});
```

El cliente es desechable: al final del ámbito, `await using` reinicia el servidor y cierra los WebSockets que abrieron los callbacks, de modo que el proceso de prueba pueda terminar. Necesita Node.js 20 o TypeScript 5.2 o posterior; en otro caso, llame a `mockServer.reset()` en un hook `afterEach`, que hace lo mismo. `mockServer.close()` cierra los WebSockets sin reiniciar.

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

    # run the inventory client against http://localhost:1080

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

    # run the inventory client against http://localhost:1080

    mockserver.verify(
      MockServer::HttpRequest.request(path: '/inventory/42'),
      times: MockServer::VerificationTimes.exactly(1)
    )
  end
end
```

Un grupo de ejemplos etiquetado `:mockserver` recibe un cliente `mockserver`, reiniciado antes y después de cada ejemplo. Se conecta a `127.0.0.1:1080`; las variables de entorno `MOCKSERVER_HOST` y `MOCKSERVER_PORT`, o un `let` `mockserver_host` o `mockserver_port`, lo cambian.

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

    // run the inventory client against http://localhost:1080

    if err := client.Verify(mockserver.Request().Path("/inventory/42"), mockserver.ExactlyTimes(1)); err != nil {
        t.Fatal(err)
    }
}
```

`NewMockServerT` registra un `t.Cleanup` que reinicia el servidor cuando terminan la prueba y sus subpruebas; `MockServerT(t, client)` hace lo mismo con un cliente que ya tiene.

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

        // run the inventory client against http://localhost:1080

        await mockServer.VerifyAsync(
            HttpRequest.Request().WithPath("/inventory/42"),
            VerificationTimes.ExactlyTimes(1));
    }
}
```

xUnit crea una instancia nueva de la clase para cada prueba, así que `InitializeAsync` reinicia el servidor antes de cada una.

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

    // run the inventory client against http://localhost:1080

    client
        .verify(HttpRequest::new().path("/inventory/42"), VerificationTimes::exactly(1))
        .unwrap();
}
```

El cliente Rust no tiene fixture propia: reinicie al comienzo de cada prueba. Con un contenedor por prueba, `testcontainers_mockserver::client(&container)` del módulo de Testcontainers da un cliente apuntado a él ([Testcontainers](../../../guide/testcontainers.md#rust)).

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

        // run the inventory client against http://localhost:1080

        $this->mockServer->verify(HttpRequest::request()->path('/inventory/42'), VerificationTimes::exactly(1));
    }
}
```

El trait conecta `$this->mockServer` con el servidor que nombra la variable de entorno `MOCKSERVER_URL`, por ejemplo `http://localhost:1080`, y lo reinicia en `setUpMockServer()` y `tearDownMockServer()`.

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Sin cliente, un arnés de pruebas envía esta petición antes de cada prueba.

<!-- /tabs -->
