# Acciones previas y posteriores

<!-- languages:begin -->
[English](../../../guide/before-and-after-actions.md) · [Русский](../../ru/guide/before-and-after-actions.md) · [中文](../../zh/guide/before-and-after-actions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/before-and-after-actions.md: 81efa9d452b3 -->

Una expectativa responde a una petición; también puede enviar peticiones propias. Una **acción posterior**
(after-action) envía una petición (un **webhook**) o llama a un callback una vez que la respuesta ha salido: para avisar
a un almacén de un pedido nuevo, copiar el tráfico a un segundo servicio o notificar a varios sistemas. Una **acción
previa** (before-action) se ejecuta antes de la respuesta y puede retenerla hasta que una dependencia haya respondido, o
sustituirla por `502` cuando no se puede llegar a la dependencia.

```mermaid
sequenceDiagram
    accTitle: El orden de las acciones previas, la respuesta y las acciones posteriores
    participant C as Código bajo prueba
    participant M as mock-server
    participant F as Control antifraude
    participant W as Almacén
    C->>M: POST /orders
    M->>F: acción previa (la respuesta espera)
    F-->>M: cualquier respuesta
    M-->>C: 201 Created
    M->>W: acción posterior (nadie espera)
```

Los ejemplos siguen el servicio de pedidos de una tienda. Cada webhook se envía a `localhost:1080`, el propio servidor,
para que puedas ejecutarlos sin nada más y comprobar con una verificación que el webhook llegó.

## Avisar a otro servicio después de responder

`afterActions` enumera lo que se hace una vez enviada la respuesta. Aquí un pedido nuevo se responde con `201` y se avisa
al almacén. La cabecera `Host` del webhook indica adónde va:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.AfterAction.afterAction;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("POST").withPath("/orders"))
    .withAfterActions(
        afterAction().withHttpRequest(
            request()
                .withMethod("POST")
                .withPath("/warehouse/notifications")
                .withHeader("Host", "localhost:1080")
                .withBody("new order from {$request.body#/customer}")
        )
    )
    .respond(response().withStatusCode(201));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { method: 'POST', path: '/orders' },
  httpResponse: { statusCode: 201 },
  afterActions: [
    {
      httpRequest: {
        method: 'POST',
        path: '/warehouse/notifications',
        headers: { Host: ['localhost:1080'] },
        body: 'new order from {$request.body#/customer}',
      },
    },
  ],
});
```

**Python**

```python
from mockserver import MockServerClient, AfterAction, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="POST", path="/orders"),
        http_response=HttpResponse(status_code=201),
        after_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="POST",
                    path="/warehouse/notifications",
                    headers={"Host": ["localhost:1080"]},
                    body="new order from {$request.body#/customer}",
                )
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequest": {
        "method": "POST",
        "path": "/warehouse/notifications",
        "headers": { "Host": ["localhost:1080"] },
        "body": "new order from {$request.body#/customer}"
      }
    }
  ]
}'
```

<!-- /tabs -->

Dale también una expectativa al almacén, para que responda, y haz un pedido:

```bash status=201,201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/warehouse/notifications" },
  "httpResponse": { "statusCode": 202 }
}'
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001"}'
```

El pedido recibe su `201` de inmediato; la notificación sigue. Un momento después el almacén la ha recibido, con el
cliente rellenado a partir del cuerpo del pedido:

```bash status=202
sleep 1
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "path": "/warehouse/notifications", "body": "new order from c-1001" },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

Una acción posterior nunca cambia ni retrasa la respuesta: sea lo que sea lo que responda el destino del webhook, o si no
se puede llegar a él, el cliente ya tiene su respuesta. Su respuesta se descarta y el fallo se registra. Varias acciones
posteriores se ejecutan de forma independiente entre sí.

## Usar valores de la petición en un webhook

Los campos de un webhook pueden contener **expresiones de ejecución** (runtime expressions), que el servidor sustituye
antes de enviarlo por valores de la petición que lo disparó:

| Expresión | Valor |
| --- | --- |
| `{$url}` | el esquema, el `Host` y la ruta de la petición, como `http://localhost:1080/orders` |
| `{$request.method}` | el método |
| `{$request.path.sku}` | un parámetro de ruta |
| `{$request.query.currency}` | un parámetro de consulta |
| `{$request.header.X-Request-Id}` | una cabecera |
| `{$request.body#/customer}` | un campo de un cuerpo JSON, mediante [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) |

Se resuelven en la ruta, los valores de las cabeceras y el cuerpo del webhook. Un valor que falta se convierte en texto
vacío. Una ruta que se resuelve en una URL absoluta, como `{$request.body#/callbackUrl}`, también fija el host y el
esquema del webhook, de modo que el código bajo prueba puede indicar adónde va su callback. Son las expresiones de los
callbacks de OpenAPI ([OpenAPI](../../../guide/openapi.md)).

### Construir el webhook desde una plantilla

Para algo más que colocar valores, como un cuerpo JSON, una condición o un valor generado, da el webhook como
`httpRequestTemplate`: una [plantilla de respuesta](../../../guide/response-templates.md) Mustache o Velocity cuya salida es la
petición completa, cabecera `Host` incluida. Ve la petición que lo dispara como `request`, con todos los ayudantes.
Cuando se cobra un pago, esta plantilla lo asienta en el libro mayor:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/payments" },
  "httpResponse": { "statusCode": 201 },
  "afterActions": [
    {
      "httpRequestTemplate": {
        "templateType": "VELOCITY",
        "template": "{ 'method': 'POST', 'path': '/ledger/entries', 'headers': { 'Host': [ 'localhost:1080' ] }, 'body': { 'amount': '$!esc.java($jsonPath.find(\"$.amount\"))', 'bookedAt': '$!now_iso_8601' } }"
      }
    }
  ]
}
EOF
```

El libro mayor recibe `{"amount": "19.99", "bookedAt": "..."}` para un pago de `{"amount": "19.99"}`.

- Una plantilla que falla, o cuya salida no es una petición válida, se registra y no se envía nada.
- Las expresiones de ejecución no se aplican a un webhook con plantilla; la plantilla lee la petición por sí misma. Solo
  ve la petición, no la respuesta que obtuvo el cliente. Sus propios `delay`, `responseOverride` y `responseModifier` se
  ignoran: usa el `delay` de la acción.
- Este servidor no ejecuta una plantilla `JAVASCRIPT`: falla y no se envía nada.

> [!WARNING]
> La salida de la plantilla se interpreta como el webhook, de modo que un valor de la petición escrito en ella sin
> escapar puede añadir campos, como un `Host` que envíe el webhook, y las credenciales de sus cabeceras, a un servidor
> elegido por quien llama. En Velocity, escapa los valores dentro de cadenas JSON con `$esc.java(...)` y en una ruta con
> `$esc.url(...)`. El `{{ }}` de Mustache escapa HTML, lo que detiene una comilla pero no una barra invertida final:
> prefiere Velocity para valores de la petición. No construyas nunca el host, el puerto o la URL a partir de la petición
> salvo que confíes en todos los llamantes, y activa `forwardProxyBlockPrivateNetworks`
> ([Configuración](configuration.md)) donde los destinos de los webhooks puedan venir de peticiones: rechaza las
> direcciones privadas, de loopback y de enlace local.

## Esperar a una dependencia antes de responder

Una acción previa que envía un webhook retiene la respuesta hasta que el webhook se responde. Con
`"failurePolicy": "FAIL_FAST"`, un webhook que no se puede enviar, o que no recibe respuesta dentro de `timeout`,
sustituye la respuesta por `502 Bad Gateway`. Aquí cada consulta de cuenta pregunta primero a un servicio antifraude y
desiste a los dos segundos:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.AfterAction.beforeAction;

import org.mockserver.model.Delay;
import org.mockserver.model.FailurePolicy;

mockServer
    .when(request().withMethod("GET").withPath("/accounts/c-1001"))
    .withBeforeActions(
        beforeAction()
            .withHttpRequest(
                request()
                    .withMethod("GET")
                    .withPath("/fraud-check/c-1001")
                    .withHeader("Host", "localhost:1080")
            )
            .withTimeout(Delay.seconds(2))
            .withFailurePolicy(FailurePolicy.FAIL_FAST)
    )
    .respond(response().withBody("{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}"));
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { method: 'GET', path: '/accounts/c-1001' },
  httpResponse: { body: JSON.stringify({ customer: 'c-1001', status: 'ACTIVE' }) },
  beforeActions: [
    {
      httpRequest: { method: 'GET', path: '/fraud-check/c-1001', headers: { Host: ['localhost:1080'] } },
      timeout: { timeUnit: 'SECONDS', value: 2 },
      failurePolicy: 'FAIL_FAST',
    },
  ],
});
```

**Python**

```python
from mockserver import Delay

mock_server.upsert(
    Expectation(
        http_request=HttpRequest(method="GET", path="/accounts/c-1001"),
        http_response=HttpResponse(body='{"customer": "c-1001", "status": "ACTIVE"}'),
        before_actions=[
            AfterAction(
                http_request=HttpRequest(
                    method="GET", path="/fraud-check/c-1001", headers={"Host": ["localhost:1080"]}
                ),
                timeout=Delay(time_unit="SECONDS", value=2),
                failure_policy="FAIL_FAST",
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-1001" },
  "httpResponse": { "body": "{\"customer\": \"c-1001\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": {
        "method": "GET",
        "path": "/fraud-check/c-1001",
        "headers": { "Host": ["localhost:1080"] }
      },
      "timeout": { "timeUnit": "SECONDS", "value": 2 },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
```

<!-- /tabs -->

El control antifraude lo responde el propio servidor, así que la consulta tiene éxito. Una acción previa depende de que
se llegue a la dependencia, no de su estado: incluso el `404` que recibe aquí el control antifraude, al no tener
expectativa, deja pasar la respuesta.

```bash
curl -s http://localhost:1080/accounts/c-1001; echo
```

```text
{"customer": "c-1001", "status": "ACTIVE"}
```

Cuando el servicio antifraude está caído, el cliente recibe `502` y un cuerpo que dice por qué. Apunta el control de una
segunda cuenta a un puerto donde no escucha nadie:

```bash status=201,502
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/accounts/c-2002" },
  "httpResponse": { "body": "{\"customer\": \"c-2002\", \"status\": \"ACTIVE\"}" },
  "beforeActions": [
    {
      "httpRequest": { "method": "GET", "path": "/fraud-check/c-2002", "headers": { "Host": ["localhost:1"] } },
      "failurePolicy": "FAIL_FAST"
    }
  ]
}'
curl -i http://localhost:1080/accounts/c-2002
```

El `502` lleva el motivo como cuerpo:

```text
before-action failed: Unable to connect to socket localhost/127.0.0.1:1
```

Un webhook que no recibe respuesta dentro de su `timeout` desiste entonces, pero su motivo nombra el `maxSocketTimeout`
del servidor, no el `timeout` que se agotó. Con el valor por defecto, un control antifraude que tarda más de los dos
segundos de arriba responde:

```text
before-action failed: Response was not received from MockServer after 20000 milliseconds, to wait longer please use "mockserver.maxSocketTimeout" system property or ConfigurationProperties.maxSocketTimeout(long milliseconds)
```

La política por defecto, `BEST_EFFORT`, registra el fallo y responde como siempre. Una acción previa con
`"blocking": false` empieza antes de la respuesta y no se espera, lo que la convierte en una notificación enviada antes
de la respuesta.

## Ejecutar varios pasos en orden

`steps` describe toda la cadena en una lista ordenada, en lugar de `beforeActions`, una acción y `afterActions`.
Exactamente un paso es el `responder`, cuya acción es la respuesta; los pasos anteriores se ejecutan como acciones
previas, los posteriores como acciones posteriores. Un reembolso, a continuación, se asienta primero en el libro mayor
(el cliente recibe `502` si no se puede llegar al libro), luego se acepta y después se avisa al almacén:

```bash status=201,201,202
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/ledger/entries" },
  "httpResponse": { "statusCode": 201 }
}'
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/refunds" },
  "steps": [
    {
      "httpRequest": { "method": "POST", "path": "/ledger/entries", "headers": { "Host": ["localhost:1080"] } },
      "failurePolicy": "FAIL_FAST"
    },
    { "httpResponse": { "statusCode": 202, "body": "refund accepted" }, "responder": true },
    {
      "httpRequest": { "method": "POST", "path": "/warehouse/notifications", "headers": { "Host": ["localhost:1080"] } }
    }
  ]
}'
curl -i -X POST http://localhost:1080/refunds -d '{"order": "1001"}'
```

El servidor rechaza una lista de pasos que no puede ejecutar, respondiendo `400` con el motivo, como `invalid expectation steps:
steps must contain exactly one step with responder=true, but none found`. Las reglas:

- exactamente un paso tiene `"responder": true`, y cada paso tiene exactamente un destino;
- un webhook (`httpRequest`) no puede ser el responder;
- `httpError` debe ser el único paso;
- `steps` no se puede combinar con `beforeActions`, ni con una acción de respuesta en el nivel superior de la
  expectativa; `afterActions` sí, y se ejecutan después de toda la lista.

Desde el cliente de Java, fija la lista con `withSteps(ExpectationStep...)` y envíala con `upsert()`, no con
`respond()`, que añadiría una acción de nivel superior; en Python, `with_steps([...])`.

## Referencia

### Una acción

`beforeActions` y `afterActions` aceptan cada una una acción o una lista. Una acción tiene un destino y, opcionalmente,
un `delay` antes de ejecutarse.

| Destino | Qué hace |
| --- | --- |
| `httpRequest` | envía un webhook, con las expresiones de ejecución resueltas |
| `httpRequestTemplate` | envía un webhook que construye una plantilla Mustache o Velocity |
| `httpClassCallback` | llama a una clase que exporta un plugin de callbacks ([Callbacks](callbacks.md)) |
| `httpObjectCallback` | llama a un cliente conectado por WebSocket |

Una acción previa acepta además:

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `blocking` | `true` | si la respuesta espera al webhook |
| `timeout` | el `maxSocketTimeout` del servidor | cuánto puede tardar un webhook bloqueante, como `{"timeUnit": "SECONDS", "value": 2}` |
| `failurePolicy` | `BEST_EFFORT` | `FAIL_FAST` responde `502` cuando el webhook falla; `BEST_EFFORT` lo registra y responde como siempre |

Solo un webhook bloquea: una acción previa de callback se ejecuta siempre sin que la respuesta espere, aunque esté
marcada como bloqueante. Un webhook falla cuando no se puede enviar, su conexión falla o no recibe respuesta a tiempo;
cualquier estado que devuelva es una respuesta. Un webhook `FAIL_FAST` que se rechaza porque su destino es una dirección
privada (con `forwardProxyBlockPrivateNetworks` activado) también falla.

### Un paso

Un paso tiene un destino y los campos `responder`, `delay`, `blocking`, `timeout` y `failurePolicy` (los tres últimos
para los pasos anteriores al responder).

| Destino | ¿Responder? |
| --- | --- |
| `httpResponse` | sí |
| `httpForward`, `httpOverrideForwardedRequest` | sí; como paso lateral, la respuesta de la petición reenviada se descarta |
| `httpClassCallback`, `httpObjectCallback` | sí |
| `httpError` | sí, como único paso |
| `httpRequest` | no; el único destino que puede bloquear |

### El orden de los eventos

1. Las acciones previas (o los pasos anteriores al responder), en orden. Un webhook `FAIL_FAST` fallido responde `502`,
   y la acción no se ejecuta.
2. La acción, que escribe la respuesta.
3. Las acciones posteriores (o los pasos posteriores al responder), una vez escrita la respuesta. Tras un `502` del paso
   1, las acciones posteriores se ejecutan igualmente; los pasos posteriores al responder, no.

## Adónde ir después

| Para | Lee |
| --- | --- |
| construir un webhook o una respuesta a partir de la petición | [Plantillas de respuesta](../../../guide/response-templates.md) |
| comprobar que los webhooks llegaron a su destino | [Verificación](../../../guide/verification.md) |
| responder a callbacks desde especificaciones OpenAPI | [OpenAPI](../../../guide/openapi.md) |
| reenviar una petición a un servicio real en lugar de responder | [Creación de expectativas](../../../guide/creating-expectations.md) |
