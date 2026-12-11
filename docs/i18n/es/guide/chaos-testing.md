# Pruebas de caos

<!-- languages:begin -->
[English](../../../guide/chaos-testing.md) · [Русский](../../ru/guide/chaos-testing.md) · [中文](../../zh/guide/chaos-testing.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/chaos-testing.md: 71efcb996d54 -->

Las pruebas de caos rompen una dependencia a propósito, para que veas qué hace tu código cuando falla: reintenta, usa una
alternativa, abre un cortacircuitos (circuit breaker) o muestra al usuario un mensaje útil. mock-server puede romper
cualquier respuesta que da, simulada o reenviada desde un servicio real, de las formas en que fallan los servicios
reales: un código de error, una respuesta tardía, una conexión cortada, un cuerpo truncado o corrupto, un cuerpo que llega
a goteo, un límite de frecuencia, una caída que se cura sola. También puede romper hosts enteros, servicios gRPC y
conexiones TCP en bruto, ejecutar un experimento temporizado en varias etapas e indicarte si se cumplieron tus objetivos
de nivel de servicio.

Los ejemplos de esta página rompen un servicio de inventario al que el código bajo prueba llama como
`GET /inventory/<sku>`, como en [Primeros pasos](../../../guide/getting-started.md); cada sección usa un artículo propio.

<!-- example-env: MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

## Hacer fallar unas pocas peticiones y luego recuperarse

Un **perfil de caos** es un objeto `chaos` en una expectativa. Cambia la respuesta que produce la acción de la
expectativa, para las peticiones que cumple. Este responde a las dos primeras peticiones del artículo 42 con
`503 Service Unavailable` y un `Retry-After` de 5 segundos, y a todas las siguientes con el nivel de existencias, que es
lo que debería conseguir al final un cliente con reintentos:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(1.0)
            .withFailRequestCount(2)
            .withRetryAfter("5")
    )
    .respond(
        response()
            .withHeader("Content-Type", "application/json")
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/42' },
  httpResponse: {
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
  chaos: { errorStatus: 503, errorProbability: 1.0, failRequestCount: 2, retryAfter: '5' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, HttpChaosProfile

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).with_chaos(
    HttpChaosProfile(error_status=503, error_probability=1.0, fail_request_count=2, retry_after="5")
).respond(
    HttpResponse(
        headers={"Content-Type": ["application/json"]},
        body='{"sku": "42", "inStock": 3}',
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "failRequestCount": 2, "retryAfter": "5" }
}'
```

<!-- /tabs -->

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

Un error inyectado tiene un cuerpo que lo dice:

```text
HTTP/1.1 503 Service Unavailable
content-type: application/json
Retry-After: 5
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

Todos los campos de un perfil son opcionales; la [referencia](#campos-del-perfil-de-caos) los enumera todos. Los clientes
aceptan los mismos campos: en Java como `httpChaosProfile().with<Field>(…)`, en Python como
`HttpChaosProfile(<field_in_snake_case>=…)` y en los demás clientes como el objeto `chaos` de la expectativa.

### Elegir qué peticiones fallan

Dos contadores fijan una **ventana** de peticiones coincidentes en la que se producen los fallos; la expectativa cuenta
sus coincidencias desde 1:

| Peticiones | Qué reciben |
| --- | --- |
| de la 1 a `succeedFirst` | la respuesta normal |
| de `succeedFirst` + 1 a `succeedFirst` + `failRequestCount` | los fallos, cada uno sujeto a su probabilidad |
| después | de nuevo la respuesta normal |

Sin `failRequestCount`, toda petición posterior a las primeras `succeedFirst` está en la ventana; sin ninguno de los dos,
lo está toda petición. Así:

- **fallan las N primeras y luego se recupera**: `failRequestCount: N`;
- **acierta N veces y luego falla para siempre**: `succeedFirst: N`;
- **falla solo la N-ésima petición**: `succeedFirst: N-1`, `failRequestCount: 1`.

Todos los fallos de esta página respetan la ventana, la latencia incluida. Una respuesta simulada que solo necesita
fallar un número de veces también puede usar el `recoverAfter` propio de su respuesta ([Crear expectativas](../../../guide/creating-expectations.md)).

## Hacer fallar una parte de las peticiones

`errorProbability` es la probabilidad, de `0.0` a `1.0`, de que una petición coincidente reciba `errorStatus` en lugar de
su respuesta: `1.0` siempre, `0.3` unas tres de cada diez, `0.0` nunca. Un perfil con `errorStatus` y sin
`errorProbability` hace fallar todas las peticiones de su ventana. Esta expectativa hace fallar alrededor del 30 % de las
peticiones del artículo 17 con `503` y le dice al cliente que espere 30 segundos:

```json expectation
{
  "httpRequest": { "path": "/inventory/17" },
  "httpResponse": { "body": "{\"sku\": \"17\", \"inStock\": 0}" },
  "chaos": { "errorStatus": 503, "errorProbability": 0.3, "retryAfter": "30" }
}
```

`retryAfter` pasa a ser la cabecera `Retry-After` solo del error inyectado, en segundos o como fecha HTTP, de 100
caracteres como máximo. Un `429` con `errorProbability: 1.0` representa una API con límite de frecuencia en cada llamada;
para un límite que deja pasar antes un número de llamadas, usa una [cuota](#limitar-la-frecuencia-tras-un-número-de-llamadas).

El `percentage` propio de la expectativa decide con qué frecuencia coincide siquiera; `errorProbability` se aplica a las
peticiones que coincidieron. Los dos se multiplican: `percentage: 50` y `errorProbability: 0.5` hacen fallar alrededor de
una cuarta parte de las peticiones.

### Hacerlo reproducible

Una probabilidad fraccionaria se sortea al azar para cada petición. Con un `seed`, el sorteo se hace siempre desde esa
semilla, de modo que la misma semilla y la misma probabilidad dan la misma decisión en cada petición y en cada
ejecución: una prueba que no debe ser inestable puede fijar el resultado.

```json expectation
{
  "httpRequest": { "path": "/inventory/18" },
  "httpResponse": { "body": "{\"sku\": \"18\", \"inStock\": 5}" },
  "chaos": {
    "errorStatus": 500,
    "errorProbability": 0.1,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 },
    "seed": 42
  }
}
```

Una `errorProbability` de `0.0` nunca inyecta y `1.0` siempre inyecta, sea cual sea la semilla. Omite la semilla donde
quieras que la proporción varíe entre peticiones. Las caídas de conexión sortean a partir de una semilla derivada de
esta, así que también son reproducibles.

## Responder tarde

`latency` retrasa cada respuesta coincidente, incluidos los errores inyectados, un tiempo fijo. Se suma al `delay` propio
de la acción y al `globalResponseDelayMillis` del servidor; un tiempo de espera del socket (`maxSocketTimeout`) más corto
que el total la corta. Este hace que el artículo 19 tarde dos segundos:

```json expectation
{
  "httpRequest": { "path": "/inventory/19" },
  "httpResponse": { "body": "{\"sku\": \"19\", \"inStock\": 8}" },
  "chaos": { "latency": { "timeUnit": "MILLISECONDS", "value": 2000 } }
}
```

Úsala para ver cómo un cliente agota su tiempo, un plazo (deadline) propagado por una cadena de llamadas o una página que
muestra su estado de carga. Un retraso que varía (uniforme, log-normal, gaussiano) es el `delay` propio de la acción con
una distribución ([Crear expectativas](../../../guide/creating-expectations.md)).

## Cortar la conexión

`dropConnectionProbability` cierra la conexión sin escribir ninguna respuesta, como hace un servidor caído o un fallo de
red; el cliente ve que la conexión se cierra sin respuesta (`curl` termina con el código 52, *Empty reply from server*).
Es el fallo más grave y se decide primero: una petición cortada no recibe ni error ni retraso. Este corta alrededor de la
mitad de las peticiones del artículo 20:

```json expectation
{
  "httpRequest": { "path": "/inventory/20" },
  "httpResponse": { "body": "{\"sku\": \"20\", \"inStock\": 1}" },
  "chaos": { "dropConnectionProbability": 0.5 }
}
```

## Limitar la frecuencia tras un número de llamadas

Una **cuota** es un contador en una ventana fija: las primeras `quotaLimit` peticiones coincidentes de la ventana se
responden, y el resto recibe `quotaErrorStatus` (`429` por defecto) con `retryAfter`, hasta que termina la ventana. La
ventana empieza con su primera petición y dura `quotaWindowMillis`. Esta deja pasar dos búsquedas por minuto:

```json expectation
{
  "httpRequest": { "path": "/inventory/search" },
  "httpResponse": { "body": "[]" },
  "chaos": { "quotaName": "inventory-account", "quotaLimit": 2, "quotaWindowMillis": 60000, "retryAfter": "60" }
}
```

```bash status=200,200,429
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
curl -i http://localhost:1080/inventory/search
```

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 60

{"error":{"type":"quota_exceeded","message":"HTTP request quota exceeded"}}
```

- Las expectativas con el mismo `quotaName` comparten un contador, como las llamadas a varios endpoints de una misma
  cuenta.
- Hacen falta los tres: `quotaName`, `quotaLimit` y `quotaWindowMillis`; si falta uno, no hay cuota.
- Una petición que supera la cuota recibe siempre el estado de la cuota: solo una conexión cortada va antes.
- Con una ventana por recuento, solo cuentan para la cuota las peticiones que caen dentro de ella.
- Los contadores son del servidor, compartidos por todas las conexiones, y un reinicio los borra.

## Dañar el cuerpo

Estos fallos conservan el estado y dañan la carga útil, para probar cómo analiza el cliente lo que recibe. No se sortean
al azar: se aplican a toda petición dentro de las ventanas de recuento y de caída, solo a la respuesta real (un error
inyectado conserva su propio cuerpo) y no a los cuerpos en streaming.

### Cortarlo o corromperlo

`truncateBodyAtFraction` conserva esa parte inicial de los bytes del cuerpo (`0.5` la primera mitad, `0.0` ninguna);
`malformedBody: true` añade un fragmento de JSON roto. Con ambos, el cuerpo se corta primero y después se añade el
fragmento. El `Content-Length` sigue al nuevo cuerpo y el `Content-Type` se conserva:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpResponse": { "body": "{\"sku\": \"7\", \"inStock\": 12, \"warehouse\": \"north\"}" },
  "chaos": { "truncateBodyAtFraction": 0.5, "malformedBody": true }
}
```

```bash
curl -i http://localhost:1080/inventory/7
```

```text
HTTP/1.1 200 OK
connection: keep-alive
content-length: 47

{"sku": "7", "inStock": {"__chaos_malformed__":
```

### Enviarlo a goteo

`slowResponseChunkSize` y `slowResponseChunkDelay` juntos envían el cuerpo en fragmentos de ese número de bytes, con ese
retraso entre ellos, como codificación de transferencia fragmentada (chunked). A diferencia de `latency`, que retiene la
respuesta entera, esto mantiene la conexión ocupada, que es para lo que sirve el tiempo de espera de lectura de un
cliente. Un tamaño de fragmento sin retraso solo fragmenta el cuerpo. Este envía el cuerpo del artículo 21 a un byte por
segundo:

```json expectation
{
  "httpRequest": { "path": "/inventory/21" },
  "httpResponse": { "body": "{\"sku\": \"21\", \"inStock\": 4}" },
  "chaos": {
    "slowResponseChunkSize": 1,
    "slowResponseChunkDelay": { "timeUnit": "SECONDS", "value": 1 }
  }
}
```

### Devolver errores de GraphQL

Un servidor GraphQL informa de los errores con `200 OK` y un arreglo `errors`, así que un fallo de estado no prueba el
manejo de errores de un cliente GraphQL. `graphqlErrors: true` sustituye el cuerpo por un sobre de error, como
`application/json` con estado `200`:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/graphql" },
  "httpResponse": { "body": "{\"data\":{\"item\":{\"sku\":\"42\",\"inStock\":3}}}" },
  "chaos": {
    "graphqlErrors": true,
    "graphqlErrorMessage": "inventory database unavailable",
    "graphqlErrorCode": "INTERNAL_SERVER_ERROR"
  }
}
```

```bash
curl -s -X POST http://localhost:1080/graphql -d '{"query": "{ item(sku: \"42\") { inStock } }"}'
```

```text
{"data":null,"errors":[{"message":"inventory database unavailable","extensions":{"code":"INTERNAL_SERVER_ERROR"}}]}
```

- `graphqlErrorMessage` es `errors[0].message`, `simulated GraphQL error` por defecto.
- `graphqlErrorCode` es `errors[0].extensions.code`; sin él no hay `extensions`. Un código ante el que el cliente actúa,
  como `UNAUTHENTICATED`, prueba esa rama.
- `graphqlNullifyData: false` conserva el cuerpo original, cuando es JSON, como `data`, para un éxito parcial con errores
  junto a los datos; un cuerpo que no es JSON da `data: null`.
- El sobre ocupa el lugar del truncamiento y del JSON corrupto; un goteo lento sigue aplicándose.

## Una caída que se cura sola

`outageAfterMillis` y `outageDurationMillis` fijan una ventana de tiempo, a partir de la primera petición coincidente de
la expectativa: los fallos se aplican desde `outageAfterMillis` después de ella hasta `outageDurationMillis` más tarde, y
las respuestas son normales antes y después. Sin `outageDurationMillis` la caída no termina nunca. Una petición recibe un
fallo solo cuando está dentro de la ventana de tiempo, de la ventana de recuento y de su sorteo de probabilidad.

El tiempo es el reloj controlable del servidor ([Control del reloj](../../../guide/clock-control.md)), así que una prueba puede avanzar
por la caída sin esperar. Congela el reloj y prepara una caída del artículo 30 que empieza un minuto después de la primera
petición y dura dos:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "freeze" }'
```

```json expectation
{
  "httpRequest": { "path": "/inventory/30" },
  "httpResponse": { "body": "{\"sku\": \"30\", \"inStock\": 2}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "outageAfterMillis": 60000, "outageDurationMillis": 120000 }
}
```

La primera petición pone en marcha el reloj de la caída y se responde:

```bash status=200
curl -i http://localhost:1080/inventory/30
```

Un minuto después la caída ha empezado:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 60000 }'
```

```bash status=503
curl -i http://localhost:1080/inventory/30
```

Dos minutos después de eso ha terminado:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "advance", "durationMillis": 120000 }'
```

```bash status=200
curl -i http://localhost:1080/inventory/30
```

## Degradar gradualmente

`degradationRampMillis` sube `errorProbability` y `dropConnectionProbability` desde cero hasta sus valores en línea recta,
a lo largo de esos milisegundos desde la primera petición coincidente de la expectativa, y luego las mantiene. Con
`errorProbability: 1.0` y una rampa de diez minutos, al principio no falla ninguna petición, tras cinco minutos falla
alrededor de la mitad y tras diez fallan todas. Así ve una alerta, y un presupuesto de errores, a una dependencia que se
queda sin un recurso poco a poco. La rampa también sigue el reloj controlable; los demás fallos no tienen rampa.

```json expectation
{
  "httpRequest": { "path": "/inventory/31" },
  "httpResponse": { "body": "{\"sku\": \"31\", \"inStock\": 6}" },
  "chaos": { "errorStatus": 503, "errorProbability": 1.0, "degradationRampMillis": 600000 }
}
```

Devuelve el reloj a su estado para el resto de la página:

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

## Romper un servicio real

Un perfil en una expectativa de reenvío rompe las respuestas de un servicio real: mock-server reenvía la petición,
recibe la respuesta del servicio y le aplica el perfil antes de pasarla. Así mock-server se convierte en un **proxy de
caos** entre tu código y la dependencia. Aquí cada petición al servicio de inventario real se reenvía, el 30 % vuelve como
`503` y todas vuelven medio segundo tarde:

```json expectation
{
  "httpRequest": { "path": "/inventory/.*" },
  "httpForward": { "host": "inventory.example.com", "port": 443, "scheme": "HTTPS" },
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  }
}
```

El código bajo prueba llama a mock-server y mock-server llama al servicio: apunta el código a él con su URL base, con su
`HTTP_PROXY` o con `proxyRemoteHost`, o redirige su tráfico con el [Proxy transparente](../../../guide/transparent-proxy.md).
[Proxy de caos en Kubernetes](../../../guide/chaos-kubernetes.md) muestra las ubicaciones en un clúster, y
[Aislar un único servicio](../../../guide/isolating-single-service.md) las configuraciones de proxy en general.

Tres cosas introducen fallos en el tráfico reenviado:

- **una expectativa de reenvío con un perfil `chaos`**, como arriba;
- **un perfil de host**, para toda expectativa de reenvío a ese host ([más abajo](#romper-todas-las-llamadas-a-un-host));
- **caos TCP**, sobre las propias conexiones ([más abajo](#romper-la-propia-conexión)).

Una petición que ninguna expectativa reconoce y que pasa directamente a su host no recibe fallos HTTP.

### Dónde se aplica un perfil

| La acción de la expectativa | `chaos` se aplica |
| --- | --- |
| `httpResponse` | sí |
| `httpResponseTemplate` | sí |
| un callback de clase de respuesta ([plugin de callbacks](../../../callback-plugins.md)) | sí |
| un callback de objeto de respuesta | no |
| `httpForward` | sí |
| una plantilla de reenvío | sí |
| un callback de clase de reenvío ([plugin de callbacks](../../../callback-plugins.md)) | sí |
| `httpOverrideForwardedRequest` | sí |
| un reenvío con validación | sí |
| un callback de objeto de reenvío | no |
| ninguna: una petición que no coincidió con nada y se proxea | no |
| `httpError` | no aplica: ya es un fallo |

## Romper todas las llamadas a un host

Un **perfil de host** se aplica a toda expectativa de reenvío cuya cabecera `Host` de la petición nombre el host (en
cualquier caso, con cualquier puerto), cuando la expectativa no tiene `chaos` propio. Se registra y se elimina sin tocar
una expectativa, lo que conviene a un despliegue que ya está en marcha:

```bash
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "inventory.svc",
  "chaos": { "errorStatus": 503, "errorProbability": 0.3 },
  "ttlMillis": 600000
}'
```

```text
{
  "status" : "registered",
  "host" : "inventory.svc",
  "ttlMillis" : 600000
}
```

- **Sustituye** el perfil de un host registrándolo de nuevo; **elimínalo** con `{ "host": "inventory.svc", "remove": true
  }`; elimínalos todos con `{ "clear": true }`. Un reinicio del servidor también los elimina.
- **`ttlMillis`** elimina el perfil por sí solo pasado ese tiempo desde que se registró: un experimento que se cae no
  puede dejar el host roto. Cuenta con el reloj controlable. Sin él, el perfil permanece hasta que se elimina.
- **`GET /mockserver/serviceChaos`** lista los perfiles, `services`, y el tiempo que le queda a cada uno,
  `ttlRemainingMillis`.
- **Las ventanas que empiezan con la primera coincidencia de una expectativa**, la ventana de recuento, la ventana de
  caída y la rampa de degradación, no tienen en un perfil de host ninguna expectativa de la que partir. Úsalo para los
  fallos que no la necesitan: errores, cortes, latencia, daño al cuerpo, cuerpos lentos, errores de GraphQL, cuotas.
- **Los clientes** tienen las mismas llamadas: en Java `setServiceChaos(host, chaos)` (o con un TTL),
  `removeServiceChaos`, `clearServiceChaos`, `serviceChaosStatus`; en Node los mismos nombres; en Python
  `set_service_chaos`, `remove_service_chaos`, `clear_service_chaos`, `service_chaos_status`. Los asistentes de IA usan la
  herramienta MCP `manage_service_chaos`, con `action` `register`, `remove` o `clear`.
- **La pestaña Chaos del panel** registra un host con un código de error, una probabilidad de error, una probabilidad de
  corte, una latencia y un TTL, lista los perfiles con sus cuentas atrás y los elimina ([Panel](../../../guide/dashboard.md)).

[Orquestadores de caos](chaos-orchestrators.md) maneja estas llamadas desde Chaos Toolkit, AWS FIS, Azure Chaos Studio y
LitmusChaos.

### Cambiar un perfil de host mientras se ejecuta

`PATCH /mockserver/serviceChaos` cambia solo los campos que se le dan, como un parche de combinación JSON (merge patch), y
conserva el resto del perfil y su tiempo de vida. Sube la tasa de error del experimento en marcha:

```bash
curl -s -X PATCH http://localhost:1080/mockserver/serviceChaos -d '{ "host": "inventory.svc", "chaos": { "errorProbability": 0.9 } }'
```

```text
{
  "status" : "patched",
  "host" : "inventory.svc",
  "chaos" : {
    "errorProbability" : 0.9,
    "errorStatus" : 503
  }
}
```

El cuerpo necesita un `host` y un `chaos` con al menos un campo. Un parche para un host sin perfil registra los campos
como un perfil nuevo, sin tiempo de vida; un parche nunca cambia un tiempo de vida. Para sustituir un perfil entero, usa
`PUT`.

## Romper la propia conexión

El **caos TCP** actúa sobre los bytes de una conexión antes de que se lean como HTTP, así que puede hacer lo que un fallo
HTTP no puede: reiniciar la conexión, no cerrarla nunca, estrangularla o cortar sus datos en trozos. Se registra por host,
como un perfil de host, en `/mockserver/tcpChaos`, y se aplica a toda conexión de ese host, el tráfico reenviado y
proxeado incluido:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{
  "host": "inventory.svc",
  "chaos": { "latencyMs": 250, "slicerChunkSize": 64 },
  "ttlMillis": 300000
}'
```

`GET /mockserver/tcpChaos` lista los perfiles bajo `hosts`, con `ttlRemainingMillis`; `PATCH` combina campos en uno;
`remove` y `clear` funcionan como para los perfiles de host, y también un reinicio. Los fallos:

| Fallo | Campo | Qué hace |
| --- | --- | --- |
| caído | `down: true` | descarta todo lo que envía el cliente, como si el servicio hubiera desaparecido |
| reinicio | `resetPeer: true` | reinicia la conexión (TCP RST) con sus primeros datos; el cliente ve *connection reset*, también sobre TLS y a través de un túnel `CONNECT` o SOCKS |
| límite | `limitDataBytes` | cierra la conexión tras recibir esa cantidad de bytes |
| segmentador | `slicerChunkSize` | corta los datos entrantes en trozos de esa cantidad de bytes |
| ancho de banda | `bandwidthBytesPerSec` | deja pasar los datos entrantes a esa velocidad, en orden |
| latencia | `latencyMs` | retrasa los datos entrantes esa cantidad de milisegundos, en orden; se retienen unos 64 KiB por conexión, y más allá el servidor deja de leer, de modo que un emisor rápido queda frenado por el control de flujo de TCP a unos 64 a 128 KiB por periodo de latencia |
| cierre lento | `slowClose: true` | retrasa 2 segundos el cierre de la conexión |
| cuelgue al cerrar | `timeout: true` | no cierra nunca la conexión, que se queda colgada |

Cuando un perfil tiene varios, primero va `down`, luego `resetPeer`, `limitDataBytes`, `slicerChunkSize`, y al final el
ancho de banda y la latencia, combinados como en un enlace real: cada trozo llega tras el tiempo de enviarlo más la
latencia.

### Fallar mientras se envía la respuesta

Otros tres fallos TCP actúan en el camino de vuelta, al escribirse la respuesta, a través del mismo endpoint:

| Fallo | Campo | Qué hace |
| --- | --- | --- |
| reinicio tras la respuesta | `resetMidResponse: true` | envía la respuesta y luego reinicia la conexión en lugar de cerrarla limpiamente: el cliente recibe la respuesta, y *connection reset* cuando sigue leyendo o envía su siguiente petición por la conexión (un cliente que se detiene en `Content-Length` puede no notarlo); también sobre TLS y a través de túneles |
| cierre lento | `slowCloseDelay` (un retraso) | retrasa ese tiempo el cierre de la conexión tras la respuesta |
| HTTP/2 GOAWAY | `http2GoAway: true` | envía una trama GOAWAY antes de la respuesta, de modo que el cliente no abre más flujos en la conexión; `http2GoAwayErrorCode` (por defecto `0`) y `http2GoAwayLastStreamId` fijan sus campos. En HTTP/1.1 la respuesta es, en cambio, `503` con `Connection: close` |

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "host": "inventory.svc", "chaos": { "resetMidResponse": true } }'
```

Se aplican a respuestas que no van en streaming. Un reinicio tras la respuesta cuenta como una conexión cortada para la
[parada de seguridad](#detener-el-caos-que-se-pasa-de-la-raya), salvo que `connectionLifecycleAutoHaltCountsRst` sea
`false`; un GOAWAY y el `503` no cuentan.

Limpia los fallos TCP y HTTP del host antes de la siguiente sección:

```bash
curl -s -X PUT http://localhost:1080/mockserver/tcpChaos -d '{ "clear": true }'
curl -s -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Romper llamadas gRPC

Para los servicios [gRPC](../../../guide/grpc.md) que simula el servidor, un **perfil de caos de gRPC** por servicio responde a las
llamadas con un estado gRPC, tarde, por encima de una cuota o con tráilers rotos, antes de que la llamada se trate como de
costumbre. Los reintentos, plazos y cortacircuitos de un cliente gRPC son suyos y reaccionan a estados gRPC, no HTTP. Este
hace fallar el 30 % de las llamadas al servicio de inventario con `UNAVAILABLE` y retrasa todas 200 ms:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{
  "service": "inventory.v1.InventoryService",
  "chaos": { "errorStatusCode": "UNAVAILABLE", "errorProbability": 0.3, "latencyMs": 200 }
}'
```

- El servicio `""` guarda un perfil para todo servicio que no tenga uno propio.
- `GET /mockserver/grpcChaos` lista los perfiles bajo `services` (con los nombres de servicio en minúsculas), con
  `ttlRemainingMillis` cuando alguno tiene tiempo de vida; `PATCH`, `remove`, `clear`, `ttlMillis` y un reinicio
  funcionan como para los perfiles de host.
- `abortAfterMessages` responde a una llamada de streaming de cliente con `ABORTED` cuando ha enviado esa cantidad de
  mensajes.
- `omitGrpcStatus: true` no envía ningún tráiler `grpc-status`, y `corruptGrpcStatus: true` envía `malformed` como su
  valor: un cliente debería tratar la llamada como fallida, no como exitosa.
- `customTrailers` añade al fallo tráilers propios, como `x-ratelimit-remaining: 0`.

Esto es independiente de la respuesta del servicio de salud, que fija `PUT /mockserver/grpc/health` ([gRPC](../../../guide/grpc.md)) y
que decide si pasa una sonda de disponibilidad. La [referencia](#campos-del-perfil-de-caos-de-grpc) enumera todos los
campos.

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpcChaos -d '{ "clear": true }'
```

## Romper un proveedor de LLM

Una respuesta de LLM simulada (`httpLlmResponse`, [Simulación de respuestas de LLM](../../../guide/llm-response-mocking.md)) admite un
perfil de caos propio que conoce el streaming: errores del proveedor con `Retry-After`, un flujo cortado a medias, un
evento malformado y una cuota. Este chat completion simulado falla el 30 % de las veces con `529`, corta su flujo tras la
mitad de sus eventos, incluye un evento roto y permite 100 llamadas por minuto:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/v1/chat/completions" },
  "httpLlmResponse": {
    "provider": "OPENAI",
    "model": "gpt-4o",
    "completion": { "text": "Item 42 has 3 in stock.", "streaming": true },
    "chaos": {
      "errorStatus": 529,
      "errorProbability": 0.3,
      "retryAfter": "2",
      "truncateMode": "MID_STREAM",
      "truncateAtFraction": 0.5,
      "malformedSse": true,
      "quotaName": "openai",
      "quotaLimit": 100,
      "quotaWindowMillis": 60000
    }
  }
}
```

Un error inyectado tiene la forma de error del proveedor. En Java el perfil es un `LlmChaosProfile` que se pasa al
`withChaos(…)` de la respuesta de LLM; los demás clientes envían el objeto `chaos` como arriba, y la herramienta MCP
`mock_llm_completion` lo toma como su argumento `chaos`. La [referencia](#campos-del-perfil-de-caos-de-llm) enumera todos
los campos.

## Drenar el servidor, como hace el apagado de un nodo

`PUT /mockserver/preemption` hace que el servidor se comporte como un nodo que se está drenando (un drain de Kubernetes,
una instancia spot reclamada): rechaza peticiones nuevas, deja que las que están en curso terminen durante un tiempo y
dice a los clientes HTTP/2 que se vayan. No detiene nada; el plano de control sigue respondiendo, así que puedes observarlo
y deshacerlo.

```bash
curl -s -X PUT http://localhost:1080/mockserver/preemption -d '{ "mode": "both", "drainMillis": 30000, "ttlMillis": 60000 }'
```

Una petición nueva recibe entonces:

```bash status=503
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 503 Service Unavailable
connection: close
Retry-After: 30
content-type: application/json; charset=utf-8

{"error":"server is draining (simulated preemption); retry elsewhere"}
```

`GET /mockserver/preemption` informa del `state` (`inactive`, `draining`, `drained`), de las peticiones en curso y del
tiempo de drenaje que queda. Deténlo:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/preemption
```

| `mode` | Una petición HTTP/1.1 nueva | Una petición HTTP/2 nueva |
| --- | --- | --- |
| `reject503` | `503`, `Retry-After`, `Connection: close` | `503`, `Retry-After` |
| `goaway` | se atiende como de costumbre | un GOAWAY en la conexión; la petición en curso se completa |
| `both` (por defecto) | `503`, `Retry-After`, `Connection: close` | un GOAWAY y `503`, `Retry-After` |

| Campo | Por defecto | Significado |
| --- | --- | --- |
| `mode` | `both` | como arriba |
| `drainMillis` | `stopDrainMillis` | cuánto tiempo pueden terminar las peticiones en curso; como máximo `preemptionSimulationMaxDrainMillis` (24 horas) |
| `ttlMillis` | `0`, ninguno | termina la simulación por sí sola pasado ese tiempo |
| `lastStreamId` | el último flujo de la conexión | el último id de flujo de la trama GOAWAY |

Un reinicio también la termina. Con una [comprobación de SLO](#comprobar-un-objetivo-de-nivel-de-servicio) puedes
afirmar que un balanceador de carga envió el tráfico a otra parte sin gastar presupuesto de errores.

## Ejecutar un experimento por etapas

Un **experimento de caos** aplica perfiles de host en etapas temporizadas: cada etapa fija perfiles para algunos hosts
durante su duración, y la siguiente los sustituye. Cuando termina la última etapa, se eliminan sus fallos. Este degrada el
servicio de inventario durante un minuto y luego corta sus conexiones durante 30 segundos:

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment -d '{
  "name": "inventory-degradation",
  "stages": [
    {
      "durationMillis": 60000,
      "profiles": {
        "inventory.svc": { "errorStatus": 429, "errorProbability": 0.1, "latency": { "timeUnit": "MILLISECONDS", "value": 200 } }
      }
    },
    {
      "durationMillis": 30000,
      "profiles": { "inventory.svc": { "dropConnectionProbability": 1.0 } }
    }
  ]
}'
```

```text
{
  "status" : "started",
  "name" : "inventory-degradation",
  "stages" : 2,
  "loop" : false
}
```

Con `"loop": true` vuelve a empezar desde la primera etapa tras la última. Se ejecuta un experimento a la vez: iniciar
otro detiene el que está en marcha. En Java, `startChaosExperiment(json)` envía el mismo cuerpo y devuelve la respuesta;
lanza `IllegalArgumentException` con el mensaje del servidor ante un `400`. El caos no necesita ningún ajuste para
activarse; la autenticación del plano de control ([Autenticación del plano de control](../../../guide/control-plane-auth.md)) es lo
único que puede rechazarlo.

```mermaid
stateDiagram-v2
    accTitle: Los estados de un experimento de caos
    [*] --> scheduled: startDelayMillis o cronSchedule
    [*] --> running: PUT /mockserver/chaosExperiment
    [*] --> aborted_baseline_unhealthy: la línea base no se cumple
    scheduled --> running: hora de inicio
    running --> completed: termina la última etapa
    running --> stopped: DELETE
    scheduled --> stopped: DELETE
    running --> halted_by_auto_halt: parada de seguridad
    running --> halted_by_slo_breach: se incumplió un objetivo
    completed --> scheduled: recurrente
```

### Observarlo y detenerlo

`GET /mockserver/chaosExperiment` responde su `status` (`none` cuando no hay experimento), la etapa en que está, el tiempo
que queda en la etapa, el recuento de bucles y la definición:

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment
```

`DELETE` lo detiene y elimina sus fallos; si no hay nada en marcha, no hace nada:

```bash
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

### Iniciarlo más tarde

- `startDelayMillis` inicia la primera etapa tras ese retraso, como máximo 7 días.
- `cronSchedule` lo inicia la próxima vez que nombra una expresión cron de cinco campos (`minuto hora día-del-mes mes
  día-de-la-semana`), en la zona horaria del servidor, con `*`, rangos (`9-17`), listas (`0,30`) y pasos (`0-59/5`); el
  día de la semana `0` es el domingo.
- Con ambos, gana la hora posterior.

Hasta entonces el experimento no aplica nada e informa `scheduled` con `startRemainingMillis`, y `DELETE` lo cancela. Un
experimento con cron se ejecuta una vez; con `"recurring": true` se programa de nuevo para la siguiente vez tras cada
ejecución que se completa, y una parada explícita, una parada de seguridad o un objetivo incumplido lo terminan para
siempre. `recurring` sin `cronSchedule` se rechaza con `400`. Este ensaya un incidente cada noche a las dos:

```json
{
  "name": "nightly-inventory-incident",
  "cronSchedule": "0 2 * * *",
  "recurring": true,
  "stages": [
    { "durationMillis": 600000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.3 } } }
  ]
}
```

### Aprobar o suspender según un objetivo

Con `sloCriteria`, el experimento comprueba un [objetivo de nivel de servicio](#comprobar-un-objetivo-de-nivel-de-servicio)
durante su propio tiempo, sin ventana que fijar:

- si un objetivo se incumple mientras se ejecuta, el experimento se detiene en el acto como `halted_by_slo_breach`, con
  veredicto `FAIL`;
- cuando termina, su estado lleva `experimentVerdict`: `PASS`, `FAIL` (se incumplió un objetivo, o lo detuvo una parada
  de seguridad) o `INCONCLUSIVE` (menos muestras que `minimumSampleCount`).

Con `baselineWindowMillis` además, primero comprueba los mismos objetivos sobre esa cantidad de tráfico anterior: si ya no
se cumplen, no arranca, para que un problema existente no se tome por el efecto del experimento. El `PUT` responde
entonces `400`, `aborted_baseline_unhealthy: …`, con el veredicto de la línea base. Ambos necesitan
`sloTrackingEnabled=true`.

```json
{
  "name": "inventory-resilience",
  "baselineWindowMillis": 60000,
  "stages": [
    { "durationMillis": 120000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.2 } } }
  ],
  "sloCriteria": {
    "minimumSampleCount": 20,
    "objectives": [
      { "sli": "ERROR_RATE", "comparator": "LESS_THAN", "threshold": 0.25 },
      { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 800 }
    ]
  }
}
```

### Etapas con fallos TCP

Una etapa puede llevar `tcpProfiles`, de host a perfil de [caos TCP](#romper-la-propia-conexión), además de `profiles` o
en su lugar, que se fijan y se eliminan en los límites de la etapa del mismo modo. Solo un experimento con `tcpProfiles`
toca los perfiles TCP; los demás dejan en paz los que registraste a mano.

```json
{
  "name": "transport-then-application",
  "stages": [
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "latencyMs": 250 } } },
    { "durationMillis": 60000, "tcpProfiles": { "inventory.svc": { "resetPeer": true } } },
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503 } } }
  ]
}
```

### Ver ejecuciones pasadas

`GET /mockserver/chaosExperiment/history` lista los últimos 50 experimentos que terminaron, el más reciente primero, cada
uno con su `name`, `status`, `terminatedAtMillis` y, con `sloCriteria`, su `verdict`; un experimento recurrente deja un
registro por ejecución. Un reinicio lo borra.

```bash
curl -s http://localhost:1080/mockserver/chaosExperiment/history
```

### Guardar experimentos por nombre

Un **experimento guardado** es una definición almacenada bajo un nombre, que se inicia al aplicarla. Los experimentos
guardados sobreviven a un reinicio y, en un clúster, están en todos los nodos.

```bash
curl -s -X PUT http://localhost:1080/mockserver/chaosExperiment/profiles/inventory-outage -d '{
  "stages": [
    { "durationMillis": 60000, "profiles": { "inventory.svc": { "errorStatus": 503, "errorProbability": 0.5 } } }
  ]
}'
curl -s -X POST http://localhost:1080/mockserver/chaosExperiment/apply/inventory-outage
curl -s -X DELETE http://localhost:1080/mockserver/chaosExperiment
```

`GET /mockserver/chaosExperiment/profiles` lista los nombres, `GET …/profiles/{name}` devuelve uno y
`DELETE …/profiles/{name}` lo elimina. Aplicar un nombre que no existe responde `404`. La pestaña Chaos del panel los
lista, guarda el experimento actual como uno de ellos y aplica o elimina los guardados.

### Límites

| Límite | Valor |
| --- | --- |
| etapas en un experimento | 50 |
| duración de una etapa | 24 horas |
| `baselineWindowMillis` | 24 horas |
| `startDelayMillis` | 7 días |
| experimentos en ejecución a la vez | 1 |

## Comprobar un objetivo de nivel de servicio

Con `sloTrackingEnabled=true`, el servidor registra la latencia y el resultado de cada petición que reenvía, el tráfico de
pruebas de carga incluido ([Inyección de carga](../../../guide/load-injection.md)). `PUT /mockserver/verifySLO` comprueba objetivos sobre
una ventana de esos registros y responde con un veredicto, cuyo código de estado indica el resultado a un paso de CI sin
leer el cuerpo:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 20,
  "upstreamHosts": ["inventory.svc"],
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 250.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}'
```

En el servidor de esta página, que no ha reenviado nada a `inventory.svc`, no hay muestras, así que el veredicto es
`INCONCLUSIVE`, cada objetivo con su motivo:

```text
{
  "name" : "inventory-slo",
  "objectiveResults" : [ {
    "comparator" : "LESS_THAN",
    "detail" : "no samples in window",
    "result" : "INCONCLUSIVE",
    "sli" : "LATENCY_P95",
    "threshold" : 250.0
  }, {
    "comparator" : "LESS_THAN_OR_EQUAL",
    "detail" : "no requests in window",
    "result" : "INCONCLUSIVE",
    "sli" : "ERROR_RATE",
    "threshold" : 0.01
  } ],
  "result" : "INCONCLUSIVE",
  "sampleCount" : 0,
  "windowFromEpochMillis" : 1796163004819,
  "windowToEpochMillis" : 1796163064819
}
```

Cuando la ventana tiene las muestras, cada objetivo tiene su `observedValue` y su propio `result`.

| `result` | Estado | Significado |
| --- | --- | --- |
| `PASS` | `200` | todos los objetivos se cumplieron en la ventana |
| `INCONCLUSIVE` | `200` | menos muestras que `minimumSampleCount`, o no se pudo calcular un objetivo |
| `FAIL` | `406` | al menos un objetivo no se cumplió |
| — | `400` | los criterios están mal formados |
| — | `403` | `sloTrackingEnabled` está desactivado |

El panel de SLO del panel de control construye los mismos criterios, ejecuta la comprobación y muestra el veredicto con sus
muestras e incumplimientos.

## Detener el caos que se pasa de la raya

La **parada de seguridad** (auto-halt) vigila cuántos fallos destructivos inyecta el servidor y, cuando alcanzan
`chaosAutoHaltErrorThreshold` dentro de `chaosAutoHaltWindowMillis`:

1. elimina todos los perfiles de host, de gRPC y de TCP;
2. detiene un experimento en marcha, como `halted_by_auto_halt`;
3. suma uno a la métrica `mock_server_chaos_auto_halt_total` y registra una advertencia con el recuento, el umbral y la
   ventana;
4. vacía su ventana, para que los perfiles nuevos no se detengan de inmediato.

Los perfiles `chaos` de las expectativas se quedan. Está desactivada por defecto:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ENABLED=true \
  -e MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD=20 \
  -e MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS=30000 \
  quay.io/oxidestack/mock-server:9.2.1
```

| Fallo | Cuenta |
| --- | --- |
| `error`, un código de error inyectado | sí |
| `drop`, una conexión cortada (y un reinicio tras la respuesta) | sí |
| `quota`, una petición por encima de una cuota | sí |
| `latency`, `slow`, `truncate`, `malformed`, `graphql` | no: la llamada recibe respuesta |

Así que un experimento de latencia sola nunca se detiene. La métrica es la única vista del estado de la parada de
seguridad; un reinicio la pone a cero.

## Observar los fallos

Con `metricsEnabled=true`, `GET /mockserver/metrics` cuenta los fallos que el servidor ha inyectado, por tipo:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_http_chaos_injected_total'
```

| Métrica | Tipo | Qué cuenta |
| --- | --- | --- |
| `mock_server_http_chaos_injected_total` | counter | fallos HTTP inyectados, por `fault_type`: `drop`, `error`, `latency`, `truncate`, `malformed`, `slow`, `quota`, `graphql` |
| `mock_server_active_service_chaos` | gauge | perfiles de host activos, por el `fault_type` que inyectan (un perfil con varios cuenta en cada uno); vuelve a 0 cuando se eliminan o expiran |
| `mock_server_chaos_auto_halt_total` | counter | veces que ha actuado la parada de seguridad |

```text
# fallos error por segundo, durante cinco minutos
rate(mock_server_http_chaos_injected_total{fault_type="error"}[5m])

# un perfil de host sigue activo
sum(mock_server_active_service_chaos) > 0

# la parada de seguridad ha actuado
mock_server_chaos_auto_halt_total > 0
```

- Con la exportación de métricas OTLP activada ([Observabilidad](../../../guide/observability.md)), el gauge se exporta para todos los
  tipos de fallo y el counter para `drop`, `error` y `latency`.
- El caos TCP y el caos gRPC no se cuentan.
- La vista Metrics del panel tiene una sección *HTTP Chaos Faults*, con una cifra por tipo de fallo y gráficos del counter
  y del gauge, en cuanto cualquiera de los dos tiene datos. Su editor de expectativas tiene un interruptor *Inject fault /
  chaos* que añade un perfil a una expectativa, y su lista de expectativas marca las que lo tienen.

## En un clúster

Con estado replicado ([Despliegue centralizado](../../../guide/centralised-deployment.md)), los perfiles de host, de TCP y de gRPC están
en todos los nodos: registrados o eliminados en uno, se aplican o terminan en todos, y su tiempo de vida y un reinicio
actúan sobre todos. Los experimentos guardados también se replican. Sin ello, cada nodo tiene los suyos.

## Cómo se elige un fallo

Para una petición que cumplió una expectativa con un perfil, dentro de sus ventanas de recuento y de caída:

```mermaid
flowchart TD
    accTitle: El orden en que un perfil de caos decide qué recibe una petición coincidente
    R[Una petición coincidente en las ventanas] --> D{¿Sale el corte?}
    D -->|sí| X[Cerrar la conexión, sin respuesta]
    D -->|no| Q{¿Supera la cuota?}
    Q -->|sí| QE[quotaErrorStatus con Retry-After]
    Q -->|no| E{¿Sale el error?}
    E -->|sí| EE[errorStatus con Retry-After]
    E -->|no| A[La respuesta de la acción]
    A --> G{¿graphqlErrors?}
    G -->|sí| GE[Sobre de error de GraphQL]
    G -->|no| B[Truncar y luego añadir JSON roto]
    QE --> L[Añadir latencia]
    EE --> L
    GE --> L
    B --> L
    L --> S[Enviar, en fragmentos lentos si se ha fijado]
```

La latencia se aplica a toda respuesta que toca el perfil, los errores inyectados incluidos; solo una conexión cortada no
la tiene.

## Referencia

### Campos del perfil de caos

| Campo | Tipo | Significado | Valores |
| --- | --- | --- | --- |
| `errorStatus` | integer | el estado de un error inyectado | 100–599 |
| `errorProbability` | number | la probabilidad de que una petición reciba el error | 0.0–1.0; ninguno: toda petición |
| `dropConnectionProbability` | number | la probabilidad de que se cierre la conexión de una petición sin respuesta; se decide antes que todo lo demás | 0.0–1.0 |
| `retryAfter` | string | el `Retry-After` de un error inyectado o de un error de cuota | segundos o una fecha HTTP, de 100 caracteres como máximo |
| `latency` | delay | se suma a toda respuesta que toca el perfil | `{ "timeUnit", "value" }` |
| `seed` | integer | hace que los sorteos de probabilidad sean los mismos cada vez | cualquier entero long |
| `succeedFirst` | integer | las primeras peticiones coincidentes que reciben la respuesta normal | ≥ 0; ninguno: 0 |
| `failRequestCount` | integer | las peticiones coincidentes posteriores a esas que reciben los fallos | ≥ 1; ninguno: todas |
| `outageAfterMillis` | integer | los fallos empiezan este tiempo después de la primera petición coincidente | ≥ 0; ninguno: 0 |
| `outageDurationMillis` | integer | los fallos duran este tiempo, luego las respuestas son normales | ≥ 1; ninguno: sin fin |
| `truncateBodyAtFraction` | number | la parte inicial de los bytes del cuerpo que se conserva | 0.0–1.0 |
| `malformedBody` | boolean | añadir JSON roto al cuerpo | ninguno: `false` |
| `slowResponseChunkSize` | integer | enviar el cuerpo en fragmentos de esta cantidad de bytes | ≥ 1 |
| `slowResponseChunkDelay` | delay | el retraso entre fragmentos; necesario con el tamaño | |
| `quotaName` | string | el contador de la cuota, compartido por las expectativas con el mismo nombre | |
| `quotaLimit` | integer | peticiones permitidas en una ventana | ≥ 1 |
| `quotaWindowMillis` | integer | la duración de la ventana fija, desde su primera petición | ≥ 1 |
| `quotaErrorStatus` | integer | el estado por encima de la cuota | 100–599; ninguno: `429` |
| `degradationRampMillis` | integer | subir las dos probabilidades desde 0 durante este tiempo desde la primera petición coincidente | ≥ 1 |
| `graphqlErrors` | boolean | sustituir el cuerpo por un sobre de error de GraphQL, estado `200` | ninguno: `false` |
| `graphqlErrorMessage` | string | `errors[0].message` | ninguno: `simulated GraphQL error` |
| `graphqlErrorCode` | string | `errors[0].extensions.code` | ninguno: sin `extensions` |
| `graphqlNullifyData` | boolean | `data: null`; `false` conserva un cuerpo JSON como `data` | ninguno: `true` |

Los fallos de cuerpo (`truncateBodyAtFraction`, `malformedBody`, `slowResponseChunk*`, `graphql*`) no se sortean al azar,
se aplican solo a la respuesta propia de la acción y omiten los cuerpos en streaming.

### Campos del perfil de caos de gRPC

| Campo | Tipo | Significado |
| --- | --- | --- |
| `errorStatusCode` | string | el estado gRPC de un fallo, por nombre; se envía como `200` con ese `grpc-status` |
| `errorMessage` | string | el `grpc-message` de un fallo |
| `errorProbability` | number | la probabilidad de que una llamada reciba el fallo, 0.0–1.0 |
| `seed` | integer | hace que el sorteo sea el mismo cada vez |
| `latencyMs` | integer | milisegundos añadidos antes de cada respuesta |
| `succeedFirst`, `failRequestCount` | integer | la ventana de recuento, como en HTTP |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | una cuota, como en HTTP; las llamadas que la superan reciben `RESOURCE_EXHAUSTED` |
| `omitGrpcStatus` | boolean | enviar el fallo sin tráiler `grpc-status`; prevalece sobre `corruptGrpcStatus` |
| `corruptGrpcStatus` | boolean | enviar `grpc-status: malformed` |
| `customTrailers` | object | tráilers añadidos al fallo |
| `abortAfterMessages` | integer | responder `ABORTED` (o `errorMessage`) cuando una llamada de streaming de cliente ha enviado esta cantidad de mensajes |

Los nombres de estado son los 17 de gRPC: `OK`, `CANCELLED`, `UNKNOWN`, `INVALID_ARGUMENT`, `DEADLINE_EXCEEDED` (4),
`NOT_FOUND`, `ALREADY_EXISTS`, `PERMISSION_DENIED`, `RESOURCE_EXHAUSTED` (8), `FAILED_PRECONDITION`, `ABORTED` (10),
`OUT_OF_RANGE`, `UNIMPLEMENTED`, `INTERNAL` (13), `UNAVAILABLE` (14), `DATA_LOSS`, `UNAUTHENTICATED` (16). Los numerados son
los que más usan las pruebas de resiliencia: plazos, cuotas, conflictos, fallos, caídas y credenciales caducadas.

### Campos del perfil de caos de LLM

| Campo | Tipo | Significado |
| --- | --- | --- |
| `errorStatus` | integer | el estado de un error inyectado del proveedor, como `429`, `529` o `500`; en cada petición salvo que se fije `errorProbability` |
| `errorProbability` | number | la probabilidad del error, sorteada una vez por respuesta |
| `retryAfter` | string | el `Retry-After` de un error inyectado o de un error de cuota |
| `truncateMode` | string | `NONE` (por defecto), o `MID_STREAM` para cortar el flujo de eventos |
| `truncateAtFraction` | number | la parte de los eventos que se envía antes del corte |
| `malformedSse` | boolean | enviar un evento roto |
| `seed` | integer | hace que el sorteo sea el mismo cada vez |
| `quotaName`, `quotaLimit`, `quotaWindowMillis` | | una cuota compartida por las respuestas con el mismo nombre |
| `quotaErrorStatus` | integer | el estado por encima de la cuota; `429` por defecto |

### Criterios de SLO

| Campo | Significado |
| --- | --- |
| `name` | se devuelve en la respuesta |
| `window.type` | `LOOKBACK`: los últimos `lookbackMillis`, en el reloj controlable; `EXPLICIT`: de `fromEpochMillis` a `toEpochMillis` |
| `minimumSampleCount` | menos muestras dan `INCONCLUSIVE` |
| `upstreamHosts` | solo las muestras de estos hosts; ninguno: todos |
| `objectives` | todos deben cumplirse para `PASS`: cada uno con un `sli`, un `comparator` (`LESS_THAN`, `LESS_THAN_OR_EQUAL`) y un `threshold` |

| SLI | Umbral |
| --- | --- |
| `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99` | milisegundos |
| `ERROR_RATE` | una fracción, 0.0–1.0; un error es un estado de 500 o más, o ningún estado |

El tráfico reenviado y el de pruebas de carga se registran juntos, por host: acota una comprobación con `upstreamHosts` o
con una ventana `EXPLICIT`. Un reinicio borra las muestras.

### Propiedades

| Propiedad | Variable de entorno | Por defecto | Efecto |
| --- | --- | --- | --- |
| `sloTrackingEnabled` | `MOCKSERVER_SLO_TRACKING_ENABLED` | `false` | registrar las peticiones reenviadas para las comprobaciones de SLO |
| `sloWindowRetentionMillis` | `MOCKSERVER_SLO_WINDOW_RETENTION_MILLIS` | `600000` | la muestra más antigua que se conserva, respecto a la más reciente |
| `sloWindowMaxSamples` | `MOCKSERVER_SLO_WINDOW_MAX_SAMPLES` | `50000` | el máximo de muestras que se conservan |
| `chaosAutoHaltEnabled` | `MOCKSERVER_CHAOS_AUTO_HALT_ENABLED` | `false` | activar la parada de seguridad |
| `chaosAutoHaltErrorThreshold` | `MOCKSERVER_CHAOS_AUTO_HALT_ERROR_THRESHOLD` | `50` | fallos destructivos en la ventana que detienen el caos |
| `chaosAutoHaltWindowMillis` | `MOCKSERVER_CHAOS_AUTO_HALT_WINDOW_MILLIS` | `60000` | la duración de la ventana |
| `connectionLifecycleAutoHaltCountsRst` | `MOCKSERVER_CONNECTION_LIFECYCLE_AUTO_HALT_COUNTS_RST` | `true` | contar un reinicio tras la respuesta para la parada de seguridad |
| `preemptionSimulationMaxDrainMillis` | `MOCKSERVER_PREEMPTION_SIMULATION_MAX_DRAIN_MILLIS` | `86400000` | el drenaje más largo que puede pedir una preempción |

### Endpoints

| Endpoint | Qué hace |
| --- | --- |
| `PUT`, `PATCH`, `GET /mockserver/serviceChaos` | perfiles de host |
| `PUT`, `PATCH`, `GET /mockserver/tcpChaos` | perfiles TCP, por host |
| `PUT`, `PATCH`, `GET /mockserver/grpcChaos` | perfiles gRPC, por servicio |
| `PUT`, `GET`, `DELETE /mockserver/preemption` | la simulación de drenaje |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment` | el experimento |
| `GET /mockserver/chaosExperiment/history` | experimentos que terminaron |
| `PUT`, `GET`, `DELETE /mockserver/chaosExperiment/profiles/{name}`, `GET …/profiles` | experimentos guardados |
| `POST /mockserver/chaosExperiment/apply/{name}` | iniciar un experimento guardado |
| `PUT /mockserver/verifySLO` | comprobar objetivos |

La [Referencia de la API](api.md) tiene sus formas completas de petición y respuesta.

## Adónde ir después

| Para | Lee |
| --- | --- |
| poner mock-server entre servicios en un clúster | [Proxy de caos en Kubernetes](../../../guide/chaos-kubernetes.md) |
| ejecutar experimentos desde Chaos Toolkit, AWS FIS, Azure Chaos Studio o LitmusChaos | [Orquestadores de caos](chaos-orchestrators.md) |
| enviar carga mientras actúan los fallos | [Inyección de carga](../../../guide/load-injection.md) |
| redirigir tráfico real a mock-server | [Proxy transparente](../../../guide/transparent-proxy.md), [Interceptación transparente](../../../guide/transparent-interception.md) |
| controlar el tiempo en las pruebas | [Control del reloj](../../../guide/clock-control.md) |
