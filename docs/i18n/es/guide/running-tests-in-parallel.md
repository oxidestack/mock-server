# Ejecutar pruebas en paralelo

<!-- languages:begin -->
[English](../../../guide/running-tests-in-parallel.md) · [Русский](../../ru/guide/running-tests-in-parallel.md) · [中文](../../zh/guide/running-tests-in-parallel.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/running-tests-in-parallel.md: 28362830e23f -->

Las pruebas que se ejecutan a la vez contra un mismo servidor se ven entre sí: la expectativa de una prueba puede responder a la petición de otra,
las peticiones de una prueba cuentan en la verificación de otra, y un reinicio en una borra la preparación de las demás. Esta
página muestra las tres formas de mantener separadas las pruebas paralelas, de la más sencilla a la más económica.

Los ejemplos de esta página ejecutan a la vez dos pruebas de una tienda contra un mismo mock de inventario. La prueba A necesita el artículo 42 en
stock; la prueba B lo necesita agotado.

```mermaid
flowchart TD
    accTitle: Dos pruebas paralelas comparten un servidor mediante espacios de nombres
    accDescr: Las peticiones de cada prueba llevan la cabecera de su espacio de nombres, así que cada una ve solo su propia expectativa para la misma ruta.
    A["La prueba A envía GET /inventory/42 con el espacio de nombres test-a"] --> M[mock-server]
    B["La prueba B envía GET /inventory/42 con el espacio de nombres test-b"] --> M
    M --> EA["la expectativa de test-a responde inStock 3"]
    M --> EB["la expectativa de test-b responde inStock 0"]
```

## Dar a cada prueba su propio servidor

Un servidor por prueba, o por proceso de trabajo de pruebas, lo mantiene todo separado: expectativas, peticiones registradas, el reloj, los almacenes.
Nada en las pruebas necesita cambiar, y una prueba puede reiniciar su servidor cuando quiera. Un servidor es un único
binario sin runtime que arrancar ([Tiempo de arranque](../../../guide/startup-time.md)), así que esta es la opción por defecto:

- con [Testcontainers](../../../guide/testcontainers.md), un contenedor por clase de prueba, cada uno en un puerto que elige Docker;
- con el binario o la imagen, uno por proceso de trabajo del ejecutor de pruebas (forks de Gradle y Maven, workers de `pytest-xdist`,
  workers de Jest), cada uno en su propio puerto, que se pasa a las pruebas de ese proceso.

El resto de esta página es para cuando las pruebas deben compartir un servidor: el código bajo prueba se despliega con una sola dirección fija,
o el servidor funciona para todo un equipo ([Despliegue centralizado](centralised-deployment.md)).

## Compartir un servidor mediante espacios de nombres

Un **espacio de nombres** (namespace) es una etiqueta en una expectativa. Una expectativa con espacio de nombres responde solo a las peticiones cuya
cabecera `X-MockServer-Namespace` lleva exactamente esa etiqueta; una expectativa sin él responde a todas las peticiones. Cada
prueba elige su propia etiqueta, la pone en sus expectativas y hace que el código bajo prueba la envíe.

La prueba A prepara el artículo 42 en stock, bajo su espacio de nombres `test-a`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(
    Expectation.when(request().withMethod("GET").withPath("/inventory/42"))
        .withNamespace("test-a")
        .thenRespond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  namespace: 'test-a',
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        namespace="test-a",
        http_request=HttpRequest(method="GET", path="/inventory/42"),
        http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "namespace": "test-a",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

La prueba B hace lo mismo para la misma ruta, bajo `test-b`, sin stock:

```json expectation
{
  "namespace": "test-b",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}
```

Ahora las peticiones de cada prueba reciben su propia respuesta, y una petición sin la cabecera no recibe ninguna:

```bash status=200,200,404
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i http://localhost:1080/inventory/42
```

El código bajo prueba tiene que reenviar la cabecera: ponla en la prueba, en el cliente que usa el código, o haz que el código transmita
una cabecera que reciba de la prueba. El nombre de la cabecera es la propiedad de configuración `matchNamespaceHeader`
([Configuración](configuration.md)), de modo que una cabecera tuya ya existente, como un id de inquilino o de traza, puede servir de etiqueta.

### Verificar y limpiar dentro de un espacio de nombres

Las peticiones registradas no se dividen por espacio de nombres: una verificación cuenta las peticiones de todas las pruebas. Pon la cabecera del espacio de nombres
en el matcher de la verificación y contará solo las peticiones de esa prueba:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "X-MockServer-Namespace": ["test-a"] }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

Cuando la prueba termina, elimina sus propias expectativas y deja en paz las de las demás. No reinicies nunca un servidor compartido entre
pruebas: un reinicio elimina las expectativas de todas.

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("test-a");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=test-a"
```

<!-- /tabs -->

Los clientes de JavaScript y Python no tienen una llamada para esto; envía la petición anterior. Una limpieza por espacio de nombres elimina solo las
expectativas de ese espacio de nombres, incluso con `type=ALL`: las peticiones registradas no tienen espacio de nombres, así que las deja. El
espacio de nombres también puede viajar como la cabecera `X-MockServer-Namespace` de la petición de limpieza en lugar del parámetro de consulta;
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` acepta el mismo filtro, para listar las expectativas de una prueba.

La prueba B queda intacta, y las peticiones de la prueba A no encuentran nada:

```bash status=200,404
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
```

## Compartir un servidor mediante un valor en cada petición

Sin espacios de nombres, la misma separación la da cualquier valor que sea único de una prueba y viaje en cada petición
que envía el código bajo prueba: una cookie de sesión, una cabecera de id de correlación, un id de cliente en la ruta. Cada prueba genera
el valor, un UUID por ejemplo, y lo nombra en cada matcher de petición de sus expectativas y verificaciones. Una
expectativa para la sesión `5f0c…` ya nunca coincide con una petición de otra sesión:

```json expectation
{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "cookies": { "sessionId": "5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42" }
  },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

```bash
curl -s -b 'sessionId=5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42' http://localhost:1080/inventory/42
```

Limpia por id de expectativa, o por un matcher de petición con el valor ([Limpiar y
reiniciar](clearing-and-resetting.md)).

## Qué siguen compartiendo las pruebas paralelas en un servidor

Los espacios de nombres y los valores únicos separan las expectativas. Todo lo demás es uno por servidor, y las pruebas paralelas sobre él deben
dejarlo en paz o ponerse de acuerdo sobre ello:

- **Las peticiones registradas.** Un solo registro de eventos para todos: una verificación sin el valor o la cabecera de la prueba cuenta las peticiones de otras
  pruebas, y las vistas de [depuración](debugging.md) muestran mezclados el tráfico y las coincidencias fallidas de todos.
  El registro guarda como máximo `maxLogEntries` entradas; con mucho tráfico paralelo se van primero las más antiguas, y una verificación
  con límite superior (`never`, `atMost`, `exactly`) falla entonces porque no se puede demostrar
  ([Verificar peticiones](../../../guide/verification.md)). Sube el límite en una ejecución larga y cargada.
- **Reiniciar y limpiar sin filtro**, que eliminan las expectativas y las peticiones de todas las pruebas.
- **El reloj** ([Control del reloj](clock-control.md)), los **escenarios** ([Escenarios con estado](../../../guide/stateful-scenarios.md)), los
  [recursos CRUD](crud-data-store.md) y el [almacén de archivos](../../../guide/file-storage.md).
- **Matchers amplios.** Una expectativa sin espacio de nombres, o una que coincide solo con `path("/api")`, responde a las peticiones de todas las
  pruebas. Da a las expectativas de cada prueba los matchers más estrechos posibles.

Una verificación que falla solo de vez en cuando suele tener una de tres causas: el código bajo prueba envía su petición en segundo plano
y la prueba verifica demasiado pronto (da a la verificación un `timeout`, [Verificar
peticiones](../../../guide/verification.md)); se coló la petición o el reinicio de otra prueba; o el
registro descartó entradas. El servidor registra una petición mientras la gestiona, así que una petición a la que tu prueba ya ha recibido respuesta
siempre está ahí para verificarla.
