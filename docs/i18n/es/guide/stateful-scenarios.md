# Escenarios con estado

<!-- languages:begin -->
[English](../../../guide/stateful-scenarios.md) · [Русский](../../ru/guide/stateful-scenarios.md) · [中文](../../zh/guide/stateful-scenarios.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/stateful-scenarios.md: 24f82973faa3 -->

Algunos servicios responden de forma distinta a la misma petición con el paso del tiempo: un pedido está pendiente hasta
que se paga, un proveedor de pagos falla dos veces y luego funciona, un trabajo termina unos segundos después de empezar.
Esta página muestra cómo hacer que mock-server haga lo mismo, para probar código que sondea, reintenta o sigue un flujo de
varios pasos.

Hay dos herramientas, y se combinan:

- un **escenario** es un estado con nombre que las expectativas leen y cambian: una expectativa puede aplicarse solo en un
  estado y llevar el escenario a otro cuando responde;
- una expectativa con **varias respuestas** responde a cada petición coincidente con la siguiente de ellas, sin ningún
  escenario.

Los ejemplos siguen un pedido, `1001`, por el servicio de pedidos de una tienda. Está pendiente hasta que el código bajo
prueba lo paga, luego pagado y luego enviado:

```mermaid
stateDiagram-v2
    accTitle: Los estados del escenario Order1001
    accDescr: El escenario empieza en Started, pasa a Paid cuando se envía el pago y a Shipped cuando salta un temporizador o lo mueve la prueba.
    [*] --> Started
    Started --> Paid: POST /orders/1001/payment
    Paid --> Shipped: un temporizador o la prueba
```

## Responder distinto después de una petición

Da a las expectativas de un mismo flujo el mismo `scenarioName`. `scenarioState` indica en qué estado se aplica una
expectativa; `newScenarioState` indica a qué estado pasa el escenario cuando responde. Todo escenario empieza en el estado
`Started`.

Estas tres expectativas hacen que `GET /orders/1001` responda `PENDING` hasta que el código bajo prueba envía el pago, y
`PAID` después:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PENDING\"}"));

mockServer
    .when(request().withMethod("POST").withPath("/orders/1001/payment"))
    .withScenarioName("Order1001")
    .withScenarioState("Started")
    .withNewScenarioState("Paid")
    .respond(response().withStatusCode(202));

mockServer
    .when(request().withMethod("GET").withPath("/orders/1001"))
    .withScenarioName("Order1001")
    .withScenarioState("Paid")
    .respond(response().withBody("{\"id\": \"1001\", \"status\": \"PAID\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PENDING' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
  },
  {
    httpRequest: { method: 'POST', path: '/orders/1001/payment' },
    httpResponse: { statusCode: 202 },
    scenarioName: 'Order1001',
    scenarioState: 'Started',
    newScenarioState: 'Paid',
  },
  {
    httpRequest: { method: 'GET', path: '/orders/1001' },
    httpResponse: { body: JSON.stringify({ id: '1001', status: 'PAID' }) },
    scenarioName: 'Order1001',
    scenarioState: 'Paid',
  },
]);
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PENDING"}'),
        scenario_name="Order1001",
        scenario_state="Started",
    ),
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders/1001/payment"),
        http_response=HttpResponse(status_code=202),
        scenario_name="Order1001",
        scenario_state="Started",
        new_scenario_state="Paid",
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/orders/1001"),
        http_response=HttpResponse(body='{"id": "1001", "status": "PAID"}'),
        scenario_name="Order1001",
        scenario_state="Paid",
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PENDING\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Started"
  },
  {
    "httpRequest": { "method": "POST", "path": "/orders/1001/payment" },
    "httpResponse": { "statusCode": 202 },
    "scenarioName": "Order1001",
    "scenarioState": "Started",
    "newScenarioState": "Paid"
  },
  {
    "httpRequest": { "method": "GET", "path": "/orders/1001" },
    "httpResponse": { "body": "{\"id\": \"1001\", \"status\": \"PAID\"}" },
    "scenarioName": "Order1001",
    "scenarioState": "Paid"
  }
]'
```

<!-- /tabs -->

Sondea el pedido, págalo (el servidor responde `202`) y sondea de nuevo:

```bash
curl -s http://localhost:1080/orders/1001; echo
curl -s -o /dev/null -X POST http://localhost:1080/orders/1001/payment
curl -s http://localhost:1080/orders/1001; echo
```

```text
{"id": "1001", "status": "PENDING"}
{"id": "1001", "status": "PAID"}
```

La expectativa del pago solo se aplica en `Started`, así que un segundo pago no encuentra ninguna expectativa y recibe
`404`, igual que un pago doble fallaría contra un servicio real:

```bash status=404
curl -i -X POST http://localhost:1080/orders/1001/payment
```

Pregunta al servidor en cualquier momento en qué punto está un escenario:

```bash
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Paid"
}
```

## Responder cada llamada con la respuesta siguiente

Una expectativa con `httpResponses`, una lista, en lugar de `httpResponse` responde a la primera petición coincidente con
la primera respuesta, a la segunda con la segunda, y así sucesivamente. No hace falta ningún escenario. El proveedor de
pagos de abajo falla dos veces con `503` y luego acepta el pago, que es lo que necesita una prueba de un bucle de
reintentos:

<!-- tabs -->

**Java**

```java
import java.util.List;

import org.mockserver.mock.ResponseMode;

mockServer
    .when(request().withMethod("POST").withPath("/payments"))
    .withResponseMode(ResponseMode.SWITCH)
    .withSwitchAfter(2)
    .respond(List.of(
        response().withStatusCode(503),
        response().withStatusCode(201).withBody("{\"paymentId\": \"p-77\"}")
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/payments' },
  httpResponses: [
    { statusCode: 503 },
    { statusCode: 201, body: JSON.stringify({ paymentId: 'p-77' }) },
  ],
  responseMode: 'SWITCH',
  switchAfter: 2,
});
```

**Python**

```python
from mockserver import ResponseMode

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/payments"),
        http_responses=[
            HttpResponse(status_code=503),
            HttpResponse(status_code=201, body='{"paymentId": "p-77"}'),
        ],
        response_mode=ResponseMode.SWITCH,
        switch_after=2,
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponses": [
    { "statusCode": 503 },
    { "statusCode": 201, "body": "{\"paymentId\": \"p-77\"}" }
  ],
  "responseMode": "SWITCH",
  "switchAfter": 2
}'
```

<!-- /tabs -->

Los dos primeros pagos fallan y todos los siguientes tienen éxito:

```bash status=503,503,201,201
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
curl -i -X POST http://localhost:1080/payments
```

`responseMode` decide qué respuesta recibe una petición:

| `responseMode` | La petición *n* recibe | Úsalo para |
| --- | --- | --- |
| `SEQUENTIAL` (por defecto) | las respuestas en orden, y luego otra vez la primera: con tres, las peticiones 1, 4, 7 reciben la primera | un valor que alterna, una página que se repite |
| `SWITCH` | cada respuesta durante `switchAfter` peticiones (por defecto `1`), y luego la siguiente; la última a partir de entonces | fallos antes de un éxito, un servicio que se degrada |
| `RANDOM` | cualquier respuesta, todas igual de probables | ruido en una prueba de larga duración |
| `WEIGHTED` | cualquier respuesta, en proporción a su entrada en `responseWeights` | una proporción de fallos, como una petición de cada cinco |

Con `SWITCH` y tres respuestas, `"switchAfter": 2` sirve la primera a las peticiones 1 y 2, la segunda a las peticiones 3
y 4, y la tercera a todas las siguientes. Sin `responseMode`, las mismas dos respuestas alternarían: `503`, `201`, `503`,
`201`.

Para una proporción de fallos, pondera las respuestas. Los pesos son relativos: `[4, 1]` y `[80, 20]` fallan en torno a
una petición de cada cinco. Un peso ausente, o menor que `1`, cuenta como `1`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/exchange-rates/EUR" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"currency\": \"EUR\", \"rate\": 1.08}" },
    { "statusCode": 504 }
  ],
  "responseMode": "WEIGHTED",
  "responseWeights": [4, 1]
}
```

Cada petición que responde una lista consume uno de los `times` de la expectativa, sea cual sea la respuesta que reciba:
una expectativa con `"times": { "remainingTimes": 3 }` responde en total a tres peticiones, no a tres rondas de su lista.

### Pedir una respuesta concreta de la lista

Una petición con la cabecera `x-mockserver-response-index` recibe la respuesta de ese índice de la lista, contando desde
`0`, sea cual sea el modo. Una prueba puede comprobar directamente cómo maneja el caso de fallo:

```bash status=504
curl -i -H 'x-mockserver-response-index: 1' http://localhost:1080/exchange-rates/EUR
```

Una petición así no hace avanzar la lista: la siguiente petición sin la cabecera recibe la respuesta que habría recibido
de todos modos. Un índice negativo, más allá del final de la lista o que no sea un número se ignora, y la petición se
responde como cualquier otra. Una expectativa con un único `httpResponse` ignora la cabecera.

## Llevar un valor a una respuesta posterior

Un flujo suele pasar un valor de una llamada a la siguiente: el código bajo prueba crea un carrito con un id de cliente y
después lo vuelve a leer esperando el mismo id. Una regla `capture` en la primera expectativa copia un valor de la
petición con la que coincide; una plantilla de respuesta en una expectativa posterior lo lee con `scenario.get`.

El carrito se crea con `POST /carts`; la regla captura el id de cliente del cuerpo JSON con el nombre `customer`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.CaptureRule.capture;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.model.CaptureRule;
import org.mockserver.model.HttpTemplate;

mockServer
    .when(request().withMethod("POST").withPath("/carts"))
    .withCapture(capture(CaptureRule.Source.jsonPath, "$.customer", "customer"))
    .respond(response().withStatusCode(201));

mockServer
    .when(request().withMethod("GET").withPath("/carts/current"))
    .respond(template(
        HttpTemplate.TemplateType.VELOCITY,
        "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('customer')\", \"items\": [] } }"
    ));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse([
  {
    httpRequest: { method: 'POST', path: '/carts' },
    capture: [{ source: 'jsonPath', expression: '$.customer', into: 'customer' }],
    httpResponse: { statusCode: 201 },
  },
  {
    httpRequest: { method: 'GET', path: '/carts/current' },
    httpResponseTemplate: {
      templateType: 'VELOCITY',
      template: '{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
    },
  },
]);
```

**Python**

```python
from mockserver import CaptureRule, CaptureSource, HttpTemplate

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/carts"),
        capture=[CaptureRule(source=CaptureSource.JSON_PATH, expression="$.customer", into="customer")],
        http_response=HttpResponse(status_code=201),
    ),
    Expectation(
        http_request=HttpRequest(method="GET", path="/carts/current"),
        http_response_template=HttpTemplate(
            template_type="VELOCITY",
            template='{ "statusCode": 200, "body": { "customer": "$!scenario.get(\'customer\')", "items": [] } }',
        ),
    ),
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "httpRequest": { "method": "POST", "path": "/carts" },
    "capture": [ { "source": "jsonPath", "expression": "$.customer", "into": "customer" } ],
    "httpResponse": { "statusCode": 201 }
  },
  {
    "httpRequest": { "method": "GET", "path": "/carts/current" },
    "httpResponseTemplate": {
      "templateType": "VELOCITY",
      "template": "{ \"statusCode\": 200, \"body\": { \"customer\": \"$!scenario.get('\''customer'\'')\", \"items\": [] } }"
    }
  }
]'
```

<!-- /tabs -->

Crea un carrito para el cliente `c-1001` y léelo de nuevo:

```bash
curl -s -o /dev/null -X POST http://localhost:1080/carts -d '{"customer": "c-1001"}'
curl -s http://localhost:1080/carts/current
```

```text
{
  "customer" : "c-1001",
  "items" : [ ]
}
```

Una regla de captura indica de dónde viene el valor (`source`), cómo encontrarlo allí (`expression`) y el nombre con el que
guardarlo (`into`). Las fuentes son `jsonPath` y `xpath` sobre el cuerpo, y `header`, `queryStringParameter`, `cookie` y
`pathParameter`, cuya expresión es el nombre que se lee. Una regla que no encuentra nada, o un valor vacío, no cambia
nada.

Un valor capturado se guarda como el estado de un escenario con el nombre de `into`, de modo que
`GET /mockserver/scenario/customer` responde `c-1001` como su `currentState`, y un reinicio lo olvida. Las plantillas lo
leen con:

| Plantilla | Leer | Escribir |
| --- | --- | --- |
| Velocity | `$!scenario.get('customer')` | `$scenario.set('Order1001', 'Paid')` |
| Mustache | `{{#scenario.get}}customer{{/scenario.get}}` | — |

`scenario.get` da `Started` para un nombre que nadie ha establecido. Velocity también tiene
`scenario.matches('Order1001', 'Paid')`, que es `true` cuando el escenario está en ese estado, y `scenario.set`, que
mueve un escenario desde dentro de una plantilla. Este servidor no ejecuta una plantilla JavaScript (su petición recibe
`500`): lee los valores capturados con Velocity o Mustache. [Plantillas de respuesta](response-templates.md) cubre los
motores de plantillas.

## Mover un escenario desde tu prueba

Una prueba puede poner un escenario en cualquier estado, sin una petición del código bajo prueba: para empezar un flujo a
medias o para hacer que una dependencia falle en el momento que elija la prueba. Lleva el pedido `1001` a `Shipped` (las
expectativas del primer ejemplo no saben nada de ese estado, así que `GET /orders/1001` ahora no encuentra ninguna):

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").trigger("Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').trigger('Shipped');
```

**Python**

```python
mock_server.scenario("Order1001").trigger("Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001/trigger -d '{ "newState": "Shipped" }'
```

<!-- /tabs -->

El servidor responde con el nuevo estado del escenario:

```text
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

### Moverlo más tarde, con un temporizador

Establecer un estado también puede programar el siguiente: el escenario entra en `state` ahora y pasa a `nextState`
después de `transitionAfterMs` milisegundos. Esto modela un trabajo que termina por sí solo, como un envío que sale del
almacén un momento después de pagar el pedido:

<!-- tabs -->

**Java**

```java
mockServer.scenario("Order1001").set("Paid", 500L, "Shipped");
```

**JavaScript**

```javascript
await mockServer.scenario('Order1001').set('Paid', { transitionAfterMs: 500, nextState: 'Shipped' });
```

**Python**

```python
mock_server.scenario("Order1001").set("Paid", transition_after_ms=500, next_state="Shipped")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/scenario/Order1001 \
  -d '{ "state": "Paid", "transitionAfterMs": 500, "nextState": "Shipped" }'
```

<!-- /tabs -->

El pedido se paga ahora y se envía medio segundo después:

```bash
curl -s http://localhost:1080/orders/1001; echo
sleep 1
curl -s http://localhost:1080/mockserver/scenario/Order1001
```

```text
{"id": "1001", "status": "PAID"}
{
  "scenarioName" : "Order1001",
  "currentState" : "Shipped"
}
```

El temporizador mueve el escenario solo si sigue en `state` cuando termina el retraso: si una petición o la prueba lo ha
llevado a otro sitio entretanto, el temporizador no hace nada. Un escenario tiene como máximo un temporizador; volver a
establecerlo lo reemplaza, y un reinicio cancela todos los temporizadores.

## Dejar que una petición mueva otro flujo

Una expectativa puede mover un escenario distinto del suyo. Sus entradas de `crossProtocolScenarios` nombran un evento, un
escenario y un estado: cuando ocurre el evento, el escenario pasa a ese estado. Esto une dos flujos que el código bajo
prueba maneja por separado, como un almacén que envía el pedido `1001` cuando recibe la nota de despacho:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/warehouse/dispatch-notes" },
  "httpResponse": { "statusCode": 202 },
  "crossProtocolScenarios": [
    {
      "trigger": "HTTP_REQUEST",
      "matchPattern": "/warehouse/dispatch-notes",
      "scenarioName": "Order1001",
      "targetState": "Shipped"
    }
  ]
}
```

| `trigger` | El evento | `matchPattern` se busca en |
| --- | --- | --- |
| `HTTP_REQUEST` | una petición que esta expectativa responde | la ruta de la petición |
| `WEBSOCKET_CONNECT` | una conexión WebSocket que el servidor acepta, en un WebSocket simulado o reenviado | la ruta de la conexión |
| `DNS_QUERY`, `GRPC_REQUEST` | se aceptan y se guardan, pero nunca se disparan (solo se disparan los dos eventos anteriores): el escenario no se mueve | — |

El escenario se mueve cuando el identificador del evento contiene `matchPattern`, o con todo evento de ese tipo cuando no
hay patrón. Un evento mueve todos los escenarios registrados para él, desde cualquier expectativa. Un registro permanece
hasta que se reinicia el servidor, aunque se borre su expectativa. En Java, `withCrossProtocolScenario(...)` añade una
entrada y `CrossProtocolScenario.onHttpPath("/warehouse", "Order1001", "Shipped")` la construye.

## Mantener separadas las sesiones

Un escenario tiene un solo estado para todo el servidor. Cuando varios clientes ejecutan a la vez el mismo flujo, como
conversaciones concurrentes con un LLM simulado, cada uno necesita el suyo: [Simulación de respuestas de LLM](llm-response-mocking.md)
asocia el escenario de una conversación a una cabecera, un parámetro de consulta o una cookie de la petición, de modo que
cada sesión recorre los estados por su cuenta. La lista de escenarios muestra ese estado como `name[value]`.

## Cómo funciona

- **El estado.** Un escenario es un nombre y un estado. Un nombre que nadie ha establecido está en `Started`; la lista de
  escenarios, `GET /mockserver/scenario`, muestra solo los nombres que algo ha establecido.
- **La coincidencia.** Una expectativa con `scenarioName` y `scenarioState` coincide con una petición solo mientras el
  escenario está en ese estado; sin `scenarioState`, el escenario no la limita. Entre las expectativas que coinciden, el
  servidor elige como siempre: la de mayor `priority`, y luego la más antigua ([Primeros pasos](getting-started.md)).
- **El avance.** Cuando una expectativa responde, el escenario pasa a su `newScenarioState`. Con `scenarioState`, el paso
  ocurre solo si el escenario sigue en ese estado, así que dos peticiones simultáneas no pueden moverlo ambas; sin
  `scenarioState`, el escenario se mueve desde cualquier estado en que esté.
- **El reinicio.** Un reinicio olvida todos los estados de escenario, valores capturados, temporizadores y registros
  entre protocolos. Borrar algunas expectativas deja los estados como están.

## Referencia

### Campos de la expectativa

| Campo | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `scenarioName` | cadena | ninguno | el escenario que la expectativa lee y mueve |
| `scenarioState` | cadena | ninguno (cualquier estado) | el estado en el que se aplica la expectativa |
| `newScenarioState` | cadena | ninguno (no se mueve) | el estado al que pasa el escenario después de que la expectativa responda |
| `httpResponses` | lista de respuestas, al menos una | ninguno | las respuestas entre las que elegir, en lugar de `httpResponse` |
| `responseMode` | `SEQUENTIAL`, `RANDOM`, `WEIGHTED` o `SWITCH` (mayúsculas) | `SEQUENTIAL` | cómo se elige una respuesta de `httpResponses` |
| `switchAfter` | entero | `1` | con `SWITCH`, a cuántas peticiones responde cada respuesta |
| `responseWeights` | lista de enteros, uno por respuesta | `1` cada una | con `WEIGHTED`, el peso relativo de cada respuesta |
| `capture` | lista de reglas de captura (o una) | ninguno | valores que copiar de la petición coincidente |
| `crossProtocolScenarios` | lista de entradas | ninguno | escenarios que mover cuando ocurre un evento |

Una regla de captura tiene `source` (`jsonPath`, `xpath`, `header`, `queryStringParameter`, `cookie`, `pathParameter`),
`expression` e `into`. El nombre de una cabecera coincide sin distinguir mayúsculas; los demás nombres, exactamente. Una
entrada entre protocolos tiene `trigger`, `scenarioName`, `targetState` y, opcionalmente, `matchPattern`.

### Plano de control

| Petición | Cuerpo | Respuesta |
| --- | --- | --- |
| `GET /mockserver/scenario` | ninguno | `{"scenarios": [{"scenarioName", "currentState"}, ...]}` |
| `GET /mockserver/scenario/{name}` | ninguno | `{"scenarioName", "currentState"}` |
| `PUT /mockserver/scenario/{name}` | `{"state"}`, opcionalmente con `"transitionAfterMs"` y `"nextState"` | el nuevo estado, y el temporizador cuando se estableció uno |
| `PUT /mockserver/scenario/{name}/trigger` | `{"newState"}` | el nuevo estado |

Un `PUT` sin su campo obligatorio responde `400` con `{"error": "'state' field is required"}` (o `'newState'`). Un
temporizador se establece solo con `transitionAfterMs` mayor que `0` y `nextState` a la vez.

| Cliente | Listar | Leer | Establecer | Disparar |
| --- | --- | --- | --- | --- |
| Java | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, afterMs, next])` | `scenario(name).trigger(state)` |
| JavaScript | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, {transitionAfterMs, nextState}])` | `scenario(name).trigger(state)` |
| Python | `scenarios()` | `scenario(name).state()` | `scenario(name).set(state[, transition_after_ms, next_state])` | `scenario(name).trigger(state)` |

El [Panel](dashboard.md) muestra cada escenario, los estados por los que ha pasado y las expectativas asociadas a él, y
puede moverlo.

## Adónde ir después

| Para | Lee |
| --- | --- |
| construir una respuesta a partir de la petición o de valores capturados | [Plantillas de respuesta](response-templates.md) |
| comprobar que el código bajo prueba envió cada paso de un flujo, en orden | [Verificación](verification.md) |
| guionizar una conversación de varios turnos con un LLM simulado | [Simulación de respuestas de LLM](llm-response-mocking.md) |
| hacer fallar una proporción de peticiones a nivel de red | [Pruebas de caos](chaos-testing.md) |
