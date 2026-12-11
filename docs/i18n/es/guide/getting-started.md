# Primeros pasos

<!-- languages:begin -->
[English](../../../guide/getting-started.md) · [Русский](../../ru/guide/getting-started.md) · [中文](../../zh/guide/getting-started.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/getting-started.md: 84a73803c118 -->

mock-server sustituye a los servicios HTTP de los que depende tu código. Le dices qué responder, apuntas tu código hacia
él en lugar del servicio real y después le preguntas qué envió tu código. Esta página te lleva por ese ciclo una vez, con
`curl` y luego desde código de prueba, en unos diez minutos.

mock-server es un sustituto directo de MockServer: sirve la misma API REST en el mismo puerto, de modo que las
bibliotecas cliente y los módulos de Testcontainers hechos para MockServer funcionan con él sin cambios
([Migrar desde MockServer](migrating.md)).

```mermaid
sequenceDiagram
    accTitle: Una prueba dirige mock-server en tres pasos
    accDescr: La prueba configura una expectativa, ejecuta el código bajo prueba, que llama a mock-server, y luego verifica lo que se envió.
    participant T as Tu prueba
    participant M as mock-server
    participant C as Código bajo prueba
    T->>M: PUT /mockserver/expectation
    M-->>T: 201 Created
    T->>C: ejecutar el escenario
    C->>M: GET /inventory/42
    M-->>C: 200 OK, el nivel de existencias
    T->>M: PUT /mockserver/verify
    M-->>T: 202 Accepted
```

Los ejemplos de esta página simulan un servicio de inventario: el código bajo prueba le pregunta cuántas unidades de un
artículo hay en existencias, `GET /inventory/42`, y recibe un pequeño documento JSON.

## Arrancar el servidor

Ejecuta la imagen. El servidor escucha en el puerto `1080`, tanto para las peticiones que simula como para las que lo
controlan:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

¿Sin Docker? Compila el binario a partir de este repositorio ([Instalación](installation.md)) y ejecútalo:

```sh
target/release/mock-server run -p 1080
```

Pregúntale si está listo. Responde `200` con su versión y los puertos en los que escucha:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

Hasta que le digas otra cosa, el servidor no tiene con qué responder, así que cada petición recibe `404 Not Found`:

```bash status=404
curl -i http://localhost:1080/inventory/1
```

[Ejecutar el servidor](running.md) cubre las demás formas de ejecutarlo: Docker Compose, Helm, Testcontainers y, desde
pruebas de Java, mediante las integraciones de JUnit y Spring.

## Decirle qué responder

Una **expectativa** (expectation) empareja un comparador de peticiones con una acción. El comparador dice a qué peticiones
se aplica; la acción, qué hacer con ellas, aquí responder con una respuesta. Esta responde a `GET /inventory/42` con el
nivel de existencias. Envíala desde tu código de prueba o con `curl` (la pestaña **REST API**):

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/42")
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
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
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42"
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

El servidor responde `201 Created` con la expectativa tal como la almacenó, ahora con un `id` y los valores por defecto
que rellenó: `times` y `timeToLive` ilimitados, así que responde a toda petición coincidente mientras el servidor esté en
marcha. Ahora la petición recibe el nivel de existencias:

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

Un comparador puede comprobar mucho más que un método y una ruta: parámetros de consulta, cabeceras, cookies, el cuerpo
como texto, JSON, XML o un esquema, o una operación de una especificación OpenAPI. Una acción también puede reenviar la
petición a un servicio real, llamar de vuelta a tu código o romper la conexión. [Crear expectativas](creating-expectations.md)
las recoge todas; [Clientes](clients.md) indica dónde obtener el cliente de tu lenguaje.

## Apuntar tu código hacia él

Configura el código bajo prueba para que llame a `http://localhost:1080` donde llamaría al servicio de inventario: la URL
base en su configuración, una variable de entorno o una propiedad que establece tu prueba. Las peticiones de todos los
servicios simulados van al mismo puerto; da a las expectativas de cada servicio sus propias rutas, o distínguelas por su
cabecera `Host`.

Cuando el código bajo prueba no se puede reconfigurar, por ejemplo porque la dirección está fija en una biblioteca, el
servidor puede colocarse en el camino como proxy ([Primeros pasos con el proxy](proxy.md)).

## Comprobar lo que envió tu código

El servidor registra cada petición que recibe, la haya comparado una expectativa o no. Una **verificación**
(verification) pregunta si las peticiones registradas incluyen las que esperas, tantas veces como esperas. Esta comprueba
que el código bajo prueba pidió el artículo 42 exactamente una vez:

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withMethod("GET")
        .withPath("/inventory/42"),
    VerificationTimes.exactly(1)
);
```

**JavaScript**

```javascript
// al menos una vez y como máximo una
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Una verificación que se cumple responde `202 Accepted`, y los clientes vuelven con normalidad. Una que falla responde
`406 Not Acceptable`, y los clientes fallan con el mismo mensaje. Pide el artículo 7, que el código nunca solicitó:

```bash status=406
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/7" },
  "times": { "atLeast": 1 }
}'
```

El mensaje nombra lo que se esperaba, enumera las peticiones recibidas y termina con un resumen de las más cercanas y de
los campos en los que difieren:

```text
verification summary:
  expected at least once but matched 0 times among 2 recorded requests
  closest non-matching requests (fewest differing fields first):
    1. GET /inventory/42 differs in: path
    2. GET /inventory/1 differs in: path
```

Para ver las propias peticiones registradas, recupéralas, filtradas por cualquier comparador de peticiones:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS" -d '{ "path": "/inventory/42" }'
```

[Verificación](verification.md) cubre las secuencias de peticiones, la verificación de las respuestas que dio el servidor
y la espera de una petición que llega más tarde.

## Restablecer entre pruebas

Las expectativas y las peticiones registradas permanecen hasta que las eliminas. Restablece el servidor antes de cada
prueba, para que las expectativas de una no puedan responder a las peticiones de otra y sus peticiones no cuenten en las
verificaciones de otra:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

Los clientes tienen la misma llamada: `mockServer.reset()` en Java y JavaScript, `mock_server.reset()` en Python. Tras un
restablecimiento, el artículo 42 vuelve a ser desconocido:

```bash status=404
curl -i http://localhost:1080/inventory/42
```

Para eliminar solo algunas expectativas o algunas peticiones registradas, consulta
[Borrado y restablecimiento](clearing-and-resetting.md). Un servidor compartido por todo un conjunto de pruebas,
restablecido entre pruebas, es mucho más rápido que un servidor por prueba ([Pruebas rápidas](fast-tests.md)).

## Cómo elige el servidor una respuesta

Cuando varias expectativas coinciden con una petición, el servidor toma la de `priority` más alta (`0` salvo que la
establezcas); entre prioridades iguales, la creada primero. Una expectativa con un número limitado de `times` deja de
coincidir cuando se ha agotado, y responde la siguiente en ese orden. Cuando ninguna expectativa coincide, el servidor
responde `404 Not Found`, a menos que esté configurado para enviar esas peticiones por proxy a un servicio real
([Primeros pasos con el proxy](proxy.md)).

```mermaid
flowchart TD
    accTitle: Cómo elige mock-server la respuesta a una petición
    R[Llega una petición] --> Q{¿Coincide con ella una expectativa activa?}
    Q -->|sí| P[Tomar la de prioridad más alta y, luego, la más antigua]
    P --> A[Ejecutar su acción y contar un uso]
    Q -->|no| N[Responder 404 Not Found]
```

Ese orden facilita escenificar fallos. Para probar que el código bajo prueba reintenta cuando el servicio de inventario
no está disponible un momento, añade una expectativa que responda `503` una vez, con una prioridad más alta que la que
responde con normalidad. Envía ambas, como en [Decirle qué responder](#decirle-qué-responder):

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 503 },
  "times": { "remainingTimes": 1 },
  "priority": 10
}
```

La primera petición recibe el `503`, que agota esa expectativa; cada petición posterior recibe el nivel de existencias:

```bash status=503,200,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Las respuestas que siguen una secuencia, una parte de las peticiones que fallan al azar y los flujos cuya respuesta
depende de las peticiones anteriores están en [Crear expectativas](creating-expectations.md) y
[Escenarios con estado](stateful-scenarios.md).

## Adónde ir después

| Para | Lee |
| --- | --- |
| comparar por cabeceras, parámetros de consulta o cuerpo, y reenviar o llamar de vuelta en lugar de responder | [Crear expectativas](creating-expectations.md) |
| arrancar un servidor para cada ejecución de pruebas desde la propia prueba | [Testcontainers](testcontainers.md) |
| crear expectativas a partir de una especificación OpenAPI, o cargarlas desde archivos al arrancar | [OpenAPI y WSDL](openapi.md), [Inicializar expectativas](initializing-expectations.md) |
| grabar el tráfico de un servicio real y reproducirlo | [Grabar y reproducir](record-and-replay.md) |
| averiguar por qué una petición no coincidió | [Resolver problemas de coincidencia](troubleshooting-matching.md) |
| ver expectativas y peticiones según ocurren | [Panel](dashboard.md) |
| simular gRPC, GraphQL o un proveedor de LLM | [gRPC](grpc.md), [GraphQL](graphql.md), [Simulación de respuestas con LLM](llm-response-mocking.md) |
| cambiar puertos, registro, límites de memoria o TLS | [Configuración](configuration.md) |
