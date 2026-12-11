# Inyección de carga

<!-- languages:begin -->
[English](../../../guide/load-injection.md) · [Русский](../../ru/guide/load-injection.md) · [中文](../../zh/guide/load-injection.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/load-injection.md: 7694b9ccf566 -->

mock-server puede enviar carga además de responderla. Un **escenario de carga** indica las peticiones que se envían y
con cuántos usuarios virtuales o iteraciones por segundo; el servidor lo ejecuta, mide cada respuesta y te dice si se
cumplieron tus presupuestos de latencia y de errores. El mismo servidor puede simular las dependencias del servicio bajo
prueba y añadirles fallos mientras corre la carga ([Pruebas de caos](chaos-testing.md)), de modo que un solo plano de
control dirige toda la prueba.

| Página | Pregunta que responde |
| --- | --- |
| [Rendimiento](../../../guide/performance.md) | ¿Cuánto tráfico puede **servir** una instancia como simulación? |
| Inyección de carga (esta página) | ¿Cómo **envío** carga desde el servidor? |
| [Rendimiento de la inyección de carga](../../../guide/load-injection-performance.md) | ¿Cuánta carga puede **enviar** el servidor y cómo escala? |

Los ejemplos de esta página hacen una prueba de carga del servicio de inventario de [Primeros pasos](../../../guide/getting-started.md):
su `GET /inventory/42` responde con el stock del artículo 42. Aquí mock-server también hace de servicio, así que los
ejemplos funcionan en una sola máquina; en una prueba real los pasos nombran tu servicio
([Apunta los pasos a tu servicio](#apunta-los-pasos-a-tu-servicio)).

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team -->

## Ejecuta una primera prueba de carga

Inicia el servidor con la generación de carga activada. Registrar un escenario siempre está permitido; iniciarlo
responde `403 Forbidden` mientras `loadGenerationEnabled` no sea `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_LOAD_GENERATION_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

Dale una respuesta al servicio de inventario, para que la carga tenga algo contra lo que ir:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

Después registra un escenario, inícialo y lee su progreso. Este sube de 1 a 5 usuarios virtuales a lo largo de dos
segundos, mantiene 5 durante otros dos, y cada usuario virtual pide el artículo 42 y espera 100 ms antes de volver a
pedirlo. La cabecera `Host` envía las peticiones al propio servidor:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.load.LoadProfile;
import org.mockserver.load.LoadScenario;
import org.mockserver.load.LoadStage;
import org.mockserver.load.LoadStep;
import org.mockserver.model.Delay;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

LoadScenario scenario = LoadScenario.loadScenario("inventory-smoke")
    .withProfile(LoadProfile.of(
        LoadStage.rampVus(1, 5, 2000),
        LoadStage.constantVus(5, 2000)))
    .withSteps(
        LoadStep.loadStep(request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeader("Host", "localhost:1080"))
            .withThinkTime(Delay.milliseconds(100)));

mockServer.loadScenario(scenario);                // registered: LOADED, nothing sent yet
mockServer.startLoadScenarios("inventory-smoke");
String status = mockServer.getLoadScenario("inventory-smoke");          // JSON, while it runs
String report = mockServer.getLoadScenarioReport("inventory-smoke");    // JSON, once it has run
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.loadScenario({
  name: 'inventory-smoke',
  profile: {
    stages: [
      { type: 'VU', startVus: 1, endVus: 5, durationMillis: 2000 },
      { type: 'VU', vus: 5, durationMillis: 2000 },
    ],
  },
  steps: [
    {
      request: { method: 'GET', path: '/inventory/42', headers: { Host: ['localhost:1080'] } },
      thinkTime: { timeUnit: 'MILLISECONDS', value: 100 },
    },
  ],
});
await mockServer.startLoadScenarios('inventory-smoke');
const status = await mockServer.getLoadScenario('inventory-smoke');
console.log(status.state); // RUNNING, then COMPLETED
const report = await mockServer.getLoadScenarioReport('inventory-smoke');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.load_scenario({
    "name": "inventory-smoke",
    "profile": {"stages": [
        {"type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000},
        {"type": "VU", "vus": 5, "durationMillis": 2000},
    ]},
    "steps": [{
        "request": {"method": "GET", "path": "/inventory/42", "headers": {"Host": ["localhost:1080"]}},
        "thinkTime": {"timeUnit": "MILLISECONDS", "value": 100},
    }],
})
mock_server.start_load_scenarios("inventory-smoke")
status = mock_server.get_load_scenario("inventory-smoke")
print(status["state"])  # RUNNING, then COMPLETED
report = mock_server.get_load_scenario_report("inventory-smoke")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-smoke",
  "profile": { "stages": [
    { "type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000 },
    { "type": "VU", "vus": 5, "durationMillis": 2000 }
  ] },
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "thinkTime": { "timeUnit": "MILLISECONDS", "value": 100 }
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-smoke" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke | jq '{state, stageIndex, currentVus, requestsSent, failed}'
```

<!-- /tabs -->

El registro responde `{ "status": "loaded", "name": "inventory-smoke", "state": "LOADED" }`, y el inicio,
`"state": "RUNNING"`. Un segundo después de empezar, el estado muestra la subida en curso:

```text
{
  "state": "RUNNING",
  "stageIndex": 0,
  "currentVus": 3,
  "requestsSent": 22,
  "failed": 0
}
```

Pasados los cuatro segundos, la ejecución está `COMPLETED` y su informe la resume:

```bash
sleep 4
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke/report | jq '{state, counts, latencyMillis}'
```

```text
{
  "state": "COMPLETED",
  "counts": {
    "requestsSent": 155,
    "succeeded": 155,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  },
  "latencyMillis": {
    "p50": 0,
    "p95": 1,
    "p99": 5,
    "p999": 10
  }
}
```

Una petición **falla** cuando no recibe respuesta (una conexión rechazada, un tiempo de espera agotado, un host que no
se resuelve, un destino que rechazan las [comprobaciones de reenvío](#apunta-los-pasos-a-tu-servicio)) o recibe un
`5xx`; cualquier otra respuesta cuenta como correcta. Para comprobar algo más, añade [comprobaciones](#comprueba-las-respuestas).

## Cómo se ejecuta un escenario

Los escenarios viven en un **registro**, por nombre. Registrar uno lo guarda y no envía nada; iniciarlo lo ejecuta; una
ejecución que termina conserva su último estado hasta que el escenario se vuelve a iniciar, se reemplaza o se elimina.

```mermaid
stateDiagram-v2
    accTitle: Los estados de un escenario de carga
    [*] --> LOADED: PUT /mockserver/loadScenario
    LOADED --> PENDING: inicio, con startDelayMillis
    LOADED --> RUNNING: inicio
    PENDING --> RUNNING: ha pasado la espera
    RUNNING --> COMPLETED: terminan las etapas, se alcanza maxRequests o se agota el feeder
    RUNNING --> STOPPED: parada, o un umbral no cumplido con abortOnFail
    PENDING --> STOPPED: parada
    COMPLETED --> RUNNING: nuevo inicio
    STOPPED --> RUNNING: nuevo inicio
    COMPLETED --> [*]: DELETE
    STOPPED --> [*]: DELETE
```

Un escenario tiene **pasos**, las peticiones que se envían, y un **perfil**, las etapas que dicen cuánta carga aplicarles
a lo largo del tiempo. Cada **usuario virtual** ejecuta **iteraciones**: en cada una envía los pasos en orden (o uno de
ellos, con la [selección ponderada](#mezcla-varias-peticiones)). Para cada paso de una iteración:

```mermaid
flowchart TD
    accTitle: Qué ocurre con cada paso de una iteración
    R[Renderizar la ruta, las cabeceras y el cuerpo con las variables de la iteración] --> C{¿Lo permiten los límites de peticiones en vuelo y de peticiones por segundo?}
    C -->|no| D[Contar una iteración descartada]
    C -->|sí| S[Enviarla a su destino]
    S --> M[Registrar latencia, estado, bytes]
    M --> K[Evaluar las comprobaciones del paso]
    K --> P[Ejecutar sus capturas]
    P --> T[Esperar su thinkTime y pasar al siguiente paso]
```

## Cuándo usar escenarios de carga

Los escenarios de carga son una llamada más al plano de control para un equipo que ya usa mock-server: simulan las
dependencias, envían la carga, añaden fallos y juzgan el resultado desde el mismo servidor. Una herramienta de carga
dedicada como k6, Gatling o JMeter conviene a una prueba que necesita más scripting que las plantillas, un protocolo que
mock-server no envía, o una gran flota coordinada de inyectores.

| Necesidad | Escenarios de carga | k6, Gatling, JMeter |
| --- | --- | --- |
| simular las dependencias y enviar carga desde un único plano de control | sí | un servidor de simulación aparte al lado |
| añadir latencia, errores y caídas mientras corre la carga | sí, el [caos](chaos-testing.md) en el mismo servidor | un inyector de fallos aparte |
| un veredicto de superado o fallido sobre los presupuestos de latencia y errores | sí: umbrales, `verifySLO`, un informe JUnit | integrado, o con scripts |
| las métricas del inyector junto a las del servicio | `mock_server_load_*` por Prometheus y OpenTelemetry | una cadena de métricas que montar |
| muchos inyectores | varias instancias iniciadas a la vez ([Rendimiento de la inyección de carga](../../../guide/load-injection-performance.md)) | un modo en clúster, o el mismo patrón |

## Apunta los pasos a tu servicio

La petición de un paso va a:

1. su `socketAddress`, cuando la tiene: `{ "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }` (`HTTPS` para
   TLS; el puerto por defecto es 80, o 443 con `HTTPS`);
2. en su defecto, el host y el puerto de su cabecera `Host`.

Un paso sin ninguno de los dos no se envía: falla con un error `connection`. Los ejemplos de esta página fijan
`"Host": ["localhost:1080"]` para llegar al servidor; para tu servicio, nómbralo:

```json
{
  "request": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Host": ["inventory.svc:8080"] },
    "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
  }
}
```

Las peticiones salen por el cliente de reenvío del servidor, así que se aplican sus ajustes: el pool de conexiones
(`forwardConnectionPoolKeepAlive`), los tiempos de espera y los certificados en los que se confía para HTTPS
([Configuración](configuration.md)). Una petición que un paso envía al propio puerto del servidor se recibe como
cualquier otra: puede coincidir con una expectativa y queda registrada, de modo que `verify`, `retrieve` y
[Generar a partir del tráfico grabado](#a-partir-del-tráfico-grabado) la ven.

El destino de un paso se comprueba como el de un reenvío. Con `forwardProxyBlockPrivateNetworks=true`, o con
`forwardProxyAllowedHosts` / `forwardProxyDeniedHosts` definidos, un paso hacia un destino que rechazan (una dirección de
loopback, privada o de enlace local, el endpoint de metadatos de la nube, un host que las listas rechazan) no se envía;
un paso HTTP simple enviado a través de [`forwardHttpProxy`](configuration.md) también se rechaza por su cabecera
`Host`. Falla con un error `blocked`, y el primer rechazo de cada ejecución se registra en la consola como WARN:
`load scenario:<name> request blocked by SSRF policy:<reason>`.

## Da forma a la carga

### Etapas

El perfil es una lista de `stages`, que se ejecutan una tras otra; la ejecución dura lo que sumen sus duraciones. Una
etapa es de uno de estos tipos:

- **`VU`, modelo cerrado.** Mantiene o hace crecer un número de usuarios virtuales concurrentes, cada uno de los cuales
  ejecuta iteraciones una tras otra. La tasa de peticiones es la que el servicio soporta: responde a *¿cómo se comporta
  el servicio con N clientes?*
- **`RATE`, modelo abierto.** Mantiene o hace crecer una tasa de llegada, en iteraciones por segundo. Las iteraciones
  empiezan según lo previsto por lento que responda el servicio, con tantos usuarios virtuales como haga falta, hasta
  el `maxVus` de la etapa. Responde a *¿cómo se comporta el servicio con R peticiones por segundo?* y muestra cómo se
  forman las colas y crece la cola de la distribución de latencia.
- **`PAUSE`.** No envía nada durante su duración, mientras los usuarios virtuales terminan; por ejemplo, para dejar
  que el servicio se recupere entre un pico y una carga sostenida.

Una etapa mantiene un valor (`vus`, `rate`) o crece entre dos (`startVus` y `endVus`, `startRate` y `endRate`) a lo
largo de una `curve`: `LINEAR` (por defecto), `QUADRATIC` (lenta al principio y luego más rápida) o `EXPONENTIAL` (aún
más pronunciada, y correcta partiendo de cero). Este perfil se calienta con 2 usuarios virtuales, hace una pausa, sube
la tasa de llegada de 5 a 20 por segundo y la mantiene:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-soak",
  "profile": { "stages": [
    { "type": "VU", "vus": 2, "durationMillis": 1000 },
    { "type": "PAUSE", "durationMillis": 500 },
    { "type": "RATE", "startRate": 5, "endRate": 20, "durationMillis": 1000, "curve": "EXPONENTIAL", "maxVus": 10 },
    { "type": "RATE", "rate": 20, "durationMillis": 1000 }
  ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

Cuando una etapa `RATE` no puede iniciar sus iteraciones dentro de `maxVus` (50 por defecto, el límite de usuarios
virtuales), la diferencia se cuenta como limitada (throttled), con el motivo `rate_limit`.

### Formas con nombre

Un `shape` en lugar de `stages` describe un patrón habitual en un solo objeto, y se expande en etapas al registrar el
escenario. `metric` indica qué controla: `VU` o `RATE`.

| `type` | El patrón | Campos |
| --- | --- | --- |
| `SPIKE` | sube desde una base hasta un pico, mantiene, baja y, opcionalmente, mantiene la base para observar la recuperación | `baseline`, `peak`, `rampUpMillis`, `holdMillis`, `rampDownMillis`, `recoveryHoldMillis`, `curve` |
| `STAIRS` | mantiene escalones, cada `step` más alto que el anterior, para encontrar dónde empieza a sufrir el servicio | `start`, `step`, `steps`, `stepDurationMillis` |
| `RAMP_HOLD` | sube de cero a un objetivo y luego lo mantiene | `target`, `rampMillis`, `holdMillis`, `curve` |

Un pico de 2 a 20 peticiones por segundo y vuelta:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-spike",
  "profile": { "shape": {
    "type": "SPIKE", "metric": "RATE", "baseline": 2, "peak": 20,
    "rampUpMillis": 1000, "holdMillis": 1000, "rampDownMillis": 1000, "recoveryHoldMillis": 1000
  } },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

Cuando un perfil tiene ambos, mandan sus `stages`. Una forma cuenta para el límite de etapas como las etapas en que se
expande, así que un `STAIRS` de 25 escalones se rechaza con `400` y
`'profile.shape' expands to 25 stages, which exceeds the maximum of 20`. Ninguna forma se expande a más de 10 000 etapas,
sea cual sea el límite.

### Ritmo y tiempo de reflexión

- **`thinkTime`** en un paso espera después de él, antes del siguiente paso, como un usuario que lee una página:
  `{ "timeUnit": "MILLISECONDS", "value": 100 }`. La espera no retiene ningún hilo.
- **`pacing`** en el escenario fija con qué frecuencia puede un usuario virtual empezar una iteración, para que un
  servicio rápido no lo haga iterar más deprisa de lo que quieres. Se aplica a las etapas `VU`; las etapas `RATE`
  fijan su propio ritmo.

| `pacing.mode` | `value` | Cada usuario virtual |
| --- | --- | --- |
| `NONE` (por defecto) | — | empieza su siguiente iteración de inmediato |
| `CONSTANT_PACING` | milisegundos | empieza una iteración como máximo cada `value` ms |
| `CONSTANT_THROUGHPUT` | iteraciones por segundo | ejecuta como máximo `value` iteraciones por segundo (un ciclo de 1000 / `value` ms) |

El ciclo cuenta la iteración entera, tiempos de reflexión incluidos, y solo retrasa el inicio de la siguiente: tras una
iteración que superó su ciclo, la siguiente empieza de inmediato. Dos usuarios virtuales con un ritmo de 500 ms envían
unas ocho peticiones en dos segundos:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-paced",
  "pacing": { "mode": "CONSTANT_PACING", "value": 500 },
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 2000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

### Inicia, detén y limita las ejecuciones

`start` acepta un nombre o varios; se ejecutan en paralelo, cada uno a partir de su propio `startDelayMillis`. Un
escenario con espera está `PENDING` hasta que esta pasa:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "names": ["inventory-soak", "inventory-paced"] }'
```

`stop` acepta `{ "name": … }`, `{ "names": [ … ] }`, `{ "all": true }` o un cuerpo vacío, que los detiene todos. Un
escenario detenido sigue registrado, `STOPPED`, y puede volver a iniciarse:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/stop -d '{ "all": true }'
```

- **Un presupuesto.** `maxRequests` termina la ejecución cuando se han enviado tantas peticiones, antes de que acaben
  sus etapas.
- **Reemplazar y eliminar.** Registrar de nuevo un nombre reemplaza su definición. `DELETE /mockserver/loadScenario/<name>`
  elimina un escenario, y `DELETE /mockserver/loadScenario` todos, deteniendo antes los que estén en marcha.
- **Al arrancar.** `loadScenarioInitializationJsonPath` nombra un archivo JSON con un array de escenarios, que se
  registran (`LOADED`, sin ejecutarse) al arrancar el servidor. Una definición no válida se registra en el log y se omite.

## Varía los datos

### Variables de plantilla

El `path`, el `body` y los valores de cabecera de cada paso se renderizan como plantillas en cada iteración, de modo que
cada petición puede llevar datos distintos. `templateType` fija el motor para todo el escenario: `VELOCITY` (por defecto,
`$iteration.index`) o `MUSTACHE` (`{{iteration.index}}`); `JAVASCRIPT` se rechaza con `400`. Un campo sin plantilla se
envía tal cual. [Plantillas de respuesta](../../../guide/response-templates.md) describe ambos motores. Cada iteración tiene:

| Variable | Velocity | Mustache | Valor |
| --- | --- | --- | --- |
| `index` | `$iteration.index` | `{{iteration.index}}` | el número de la iteración entre todos los usuarios virtuales, desde 0 |
| `vuId` | `$iteration.vuId` | `{{iteration.vuId}}` | el número del usuario virtual, desde 0 |
| `vuIteration` | `$iteration.vuIteration` | `{{iteration.vuIteration}}` | el número de la iteración dentro de su usuario virtual, desde 0 |
| `elapsedMillis` | `$iteration.elapsedMillis` | `{{iteration.elapsedMillis}}` | milisegundos desde que empezó la ejecución |
| `count` | `$iteration.count` | `{{iteration.count}}` | peticiones enviadas hasta ahora, por todos los usuarios virtuales |
| `data` | `$iteration.data.sku` | `{{iteration.data.sku}}` | la fila del [alimentador](#alimenta-filas-de-datos-de-prueba), por columna |
| `captured` | `$iteration.captured.token` | `{{iteration.captured.token}}` | valores [capturados](#pasa-un-valor-de-un-paso-al-siguiente) por pasos anteriores |

### Alimenta filas de datos de prueba

Un `feeder` da a cada iteración una fila de una tabla, como `iteration.data`. Da las filas en línea como `rows`, un
array de objetos, o como `data` con un `format` `CSV` o `JSON`, que se analiza al registrar el escenario; con ambos,
manda `rows`. La `strategy` elige la fila:

| `strategy` | Fila para cada iteración | Cuando se acaban las filas |
| --- | --- | --- |
| `CIRCULAR` (por defecto) | la siguiente, según el número de iteración | vuelve a empezar por la primera |
| `RANDOM` | cualquiera, al azar | nunca |
| `SEQUENTIAL` | cada fila una vez, en orden | la ejecución se completa |

Este pide tres artículos, uno cada vez, y después se completa:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/.*" },
  "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 1}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-skus",
  "templateType": "MUSTACHE",
  "feeder": { "strategy": "SEQUENTIAL", "format": "CSV", "data": "sku,warehouse\n42,north\n7,south\n13,north" },
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 5000 } ] },
  "steps": [ { "request": {
    "method": "GET",
    "path": "/inventory/{{iteration.data.sku}}",
    "headers": { "Host": ["localhost:1080"], "X-Warehouse": ["{{iteration.data.warehouse}}"] }
  } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-skus" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-skus | jq '{state, requestsSent}'
```

```text
{
  "state": "COMPLETED",
  "requestsSent": 3
}
```

El servidor recibió `GET /inventory/42`, `/inventory/7` y `/inventory/13`, cada uno con su almacén en `X-Warehouse`.

### Pasa un valor de un paso al siguiente

Las `captures` de un paso toman un valor de su respuesta y lo guardan, por nombre, para los pasos posteriores de la misma
iteración; la siguiente iteración, y cada uno de los demás usuarios virtuales, empieza sin él. El caso clásico es un
inicio de sesión que devuelve un token:

| `source` | `expression` | Captura |
| --- | --- | --- |
| `BODY_JSONPATH` | un JSONPath | su resultado en el cuerpo; una lista de un elemento da ese elemento |
| `HEADER` | un nombre de cabecera | el primer valor de la cabecera |
| `BODY_REGEX` | una expresión regular | su primer grupo, en la primera coincidencia del cuerpo |

Una captura nunca hace fallar la ejecución: cuando nada coincide, la variable toma el `defaultValue` de la captura o
queda sin definir.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "POST", "path": "/auth/login" },
  "httpResponse": { "statusCode": 200, "body": "{\"accessToken\": \"t-8f2c\"}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "login-then-stock",
  "templateType": "MUSTACHE",
  "maxRequests": 2,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 3000 } ] },
  "steps": [
    {
      "name": "login",
      "request": {
        "method": "POST", "path": "/auth/login",
        "headers": { "Host": ["localhost:1080"] },
        "body": "{\"user\": \"picker-{{iteration.vuId}}\"}"
      },
      "captures": [ { "name": "token", "source": "BODY_JSONPATH", "expression": "$.accessToken" } ]
    },
    {
      "name": "stock",
      "request": {
        "method": "GET", "path": "/inventory/42",
        "headers": { "Host": ["localhost:1080"], "Authorization": ["Bearer {{iteration.captured.token}}"] }
      }
    }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "login-then-stock" }'
sleep 1
```

La petición de stock llega con el token que devolvió el inicio de sesión:

```bash
curl -s -X PUT http://localhost:1080/mockserver/retrieve?type=REQUESTS \
  -d '{ "path": "/inventory/42", "headers": { "Authorization": ["Bearer .*"] } }' | jq -c '.[0].headers.Authorization'
```

```text
["Bearer t-8f2c"]
```

## Mezcla varias peticiones

Por defecto una iteración envía todos sus pasos en orden (`stepSelection: SEQUENTIAL`), como el recorrido de un
usuario. Con `stepSelection: WEIGHTED`, una iteración envía un paso, elegido al azar en proporción al `weight` de los
pasos (1 si falta; debe ser mayor que 0). Así se modela una mezcla de tráfico en un único escenario, aquí un 70 % de
consultas de stock, un 20 % de búsquedas y un 10 % de reservas:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-mix",
  "stepSelection": "WEIGHTED",
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 1000 } ] },
  "steps": [
    { "name": "stock",   "weight": 7, "request": { "method": "GET",  "path": "/inventory/42",      "headers": { "Host": ["localhost:1080"] } } },
    { "name": "search",  "weight": 2, "request": { "method": "GET",  "path": "/inventory?q=bolts", "headers": { "Host": ["localhost:1080"] } } },
    { "name": "reserve", "weight": 1, "request": { "method": "POST", "path": "/reservations",      "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
```

Una iteración sigue tomando una fila del feeder, y el pacing mide su único paso. Las capturas no tienen un paso
posterior al que alimentar.

## Comprueba las respuestas

Una prueba de carga que solo cuenta errores pasa aunque el servicio responda `200` con el cuerpo equivocado. Los `checks`
de un paso afirman algo de cada respuesta, como hace un `check` de k6:

| Campo | Valores | Significado |
| --- | --- | --- |
| `source` | `STATUS`, `HEADER` (con `headerName`), `BODY_JSONPATH` (con `jsonPath`) | qué leer de la respuesta |
| `comparator` | `EQUALS`, `NOT_EQUALS`, `CONTAINS`, `MATCHES`, `GT`, `LT`, `GTE`, `LTE` | cómo compararlo; `MATCHES` es una expresión regular de coincidencia completa; `GT`, `LT`, `GTE` y `LTE` comparan números y fallan cuando alguno de los lados no lo es |
| `value` | texto | con qué compararlo |

Una comprobación nunca hace fallar su petición: cuenta un acierto o un fallo, en la métrica `mock_server_load_checks`
(`outcome` `pass` o `fail`), en los `checkResults` de la ejecución y en el umbral `CHECK_FAILURE_RATE`. Una
comprobación que no puede evaluarse (un JSONPath que no se aplica, ninguna respuesta) cuenta como fallida.

Este escenario comprueba el estado de cada respuesta, su tipo de contenido y que haya más de cinco artículos en stock,
con un umbral que hace fallar la ejecución cuando falla más del 1 % de las comprobaciones:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-checked",
  "profile": { "stages": [ { "type": "RATE", "rate": 10, "durationMillis": 2000 } ] },
  "thresholds": [
    { "metric": "CHECK_FAILURE_RATE", "comparator": "LESS_THAN", "threshold": 0.01 },
    { "metric": "LATENCY_P99", "comparator": "LESS_THAN", "threshold": 500 }
  ],
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "checks": [
      { "source": "STATUS", "comparator": "EQUALS", "value": "200" },
      { "source": "HEADER", "headerName": "Content-Type", "comparator": "CONTAINS", "value": "application/json" },
      { "source": "BODY_JSONPATH", "jsonPath": "$.inStock", "comparator": "GT", "value": "5" }
    ]
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-checked" }'
sleep 3
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq '{state, verdict, checkResults}'
```

Ninguna petición falló, pero el artículo 42 tiene solo 3 en stock, así que falló un tercio de las comprobaciones y el
veredicto de la ejecución es `FAIL`:

```text
{
  "state": "COMPLETED",
  "verdict": "FAIL",
  "checkResults": [
    { "step": "0", "source": "HEADER", "detail": "Content-Type", "comparator": "CONTAINS", "value": "application/json", "passed": 19, "failed": 0 },
    { "step": "0", "source": "STATUS", "comparator": "EQUALS", "value": "200", "passed": 19, "failed": 0 },
    { "step": "0", "source": "BODY_JSONPATH", "detail": "$.inStock", "comparator": "GT", "value": "5", "passed": 0, "failed": 19 }
  ]
}
```

## Superar o fallar una ejecución

### Umbrales

Los `thresholds` de un escenario se juzgan mientras se ejecuta, con las mediciones de esa misma ejecución, y le dan un
**veredicto**: `PASS` mientras se cumplan todos los umbrales, `FAIL` en cuanto uno no se cumple. El veredicto es `null`
hasta la primera respuesta, así que ninguna ejecución falla sin datos.

| Campo | Valores |
| --- | --- |
| `metric` | `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99`, `LATENCY_P999` (milisegundos), `ERROR_RATE` (0 a 1), `THROUGHPUT_RPS` (peticiones por segundo), `CHECK_FAILURE_RATE` (0 a 1; 0 si no se ejecutó ninguna comprobación) |
| `comparator` | `LESS_THAN`, `LESS_THAN_OR_EQUAL`, `GREATER_THAN`, `GREATER_THAN_OR_EQUAL` |
| `threshold` | el número con el que comparar |

Con `abortOnFail: true`, un `FAIL` detiene la ejecución de inmediato: termina `STOPPED`, con `abortedByThreshold`
activado. Una ejecución sin él siempre termina sus etapas e informa de su veredicto final. `abortGraceMillis` retiene
el aborto durante los primeros milisegundos de la ejecución, para que un arranque ruidoso no pueda terminarla; el
veredicto se sigue informando mientras tanto. Los `thresholdResults` de la ejecución dan el valor observado de cada
umbral y si se cumplió.

### En un trabajo de CI

Espera a que termine la ejecución y lee entonces su veredicto, o pide el informe como JUnit XML para el informe de
pruebas del CI. En código de prueba:

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertFalse;

String report = mockServer.getLoadScenarioReport("inventory-checked", "junit");
java.nio.file.Files.writeString(java.nio.file.Path.of("target/load-report.xml"), report);
assertFalse(report.contains("<failure"), report);
```

**JavaScript**

```javascript
const report = await mockServer.getLoadScenarioReport('inventory-checked');
expect(report.verdict).not.toBe('FAIL');
```

**Python**

```python
report = mock_server.get_load_scenario_report("inventory-checked")
assert report["verdict"] != "FAIL", report
```

**REST API**

```bash
curl -s "http://localhost:1080/mockserver/loadScenario/inventory-checked/report?format=junit" -o load-report.xml
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked/report | jq -r .verdict
```

<!-- /tabs -->

Desde un shell, consulta hasta que la ejecución haya terminado y convierte el veredicto en el estado de salida:

```bash
until [ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .state)" != RUNNING ]; do sleep 1; done
[ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .verdict)" != FAIL ] || echo "load test failed"
```

### El informe

`GET /mockserver/loadScenario/<name>/report` informa de la ejecución tal como está mientras corre, y tal como terminó
después; responde `404` para un escenario que nunca se ejecutó.

- **JSON**, por defecto: `scenario`, `runId`, `state`, `verdict`, `abortedByThreshold`; `timing` (`startedAtEpochMillis`,
  `endedAtEpochMillis`, `durationMillis`); `counts` (`requestsSent`, `succeeded`, `failed`, `droppedIterations`,
  `errorRate`); `latencyMillis` (`p50`, `p95`, `p99`, `p999`); `thresholdResults` y `checkResults`.
- **JUnit XML**, con `?format=junit`: un `<testsuite name="load:<name>">` con los recuentos y percentiles como
  `<properties>`, un `<testcase>` por cada umbral y cada comprobación, con un `<failure>` cuando no se cumplió, y un
  `<testcase name="run completed">` que falla cuando la ejecución terminó con un veredicto `FAIL`, la detuvo un umbral
  o se detuvo con peticiones fallidas. Para la ejecución anterior:

```text
<testcase name="threshold: CHECK_FAILURE_RATE LESS_THAN 0.01">
  <failure message="observed 0.3333333333333333 LESS_THAN 0.01 not satisfied"/>
</testcase>
<testcase name="check: step 0 BODY_JSONPATH $.inStock GT 5" assertions="19">
  <failure message="19 of 19 evaluations failed"/>
</testcase>
<testcase name="run completed">
  <failure message="run finished with a FAIL threshold verdict"/>
  <system-out>requestsSent=19 succeeded=19 failed=0 errorRate=0 p95Millis=0 p99Millis=1</system-out>
</testcase>
```

### Objetivos de nivel de servicio durante la ejecución

Con `sloTrackingEnabled=true`, cada respuesta que recibe un paso de carga es también una muestra para
`PUT /mockserver/verifySLO`, bajo el ámbito `FORWARD`, por host de destino, junto con el tráfico proxificado del
servidor. Tras una ejecución, afirma tus objetivos sobre una ventana que la cubra a ella y solo a ella, para que no
cuente otro tráfico:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 10,
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 200.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}' | jq '{result, sampleCount}'
```

La verificación responde `200` con `"result": "PASS"` cuando se cumplieron los objetivos, y `406` con `FAIL` cuando no.
`upstreamHosts` la limita a los hosts que nombres. [Pruebas de caos](chaos-testing.md) describe `verifySLO` por
completo: sus ventanas, sus medidas y su respuesta.

## Genera un escenario

Dos endpoints escriben un escenario por ti, lo registran como `LOADED` y lo devuelven, para que lo leas y lo edites
antes de iniciarlo. Ninguno envía nada, y ambos funcionan con la generación de carga desactivada.

### A partir de una especificación OpenAPI

`PUT /mockserver/loadScenario/generateFromOpenAPI` crea un paso por cada operación de una especificación, con un cuerpo
de ejemplo y su `Content-Type` para una operación que recibe cuerpo, igual que [OpenAPI y WSDL](../../../guide/openapi.md) crea
expectativas a partir de ella.

| Campo | Obligatorio | Significado |
| --- | --- | --- |
| `name` | sí | el nombre del escenario |
| `specUrlOrPayload` | sí | la especificación, en línea (JSON o YAML) o como URL o ruta de archivo |
| `target` | no | `{ host, port, scheme }` para cada paso; si no, la primera entrada `servers` de la especificación; si no, los pasos solo tienen ruta |
| `profile` | no | el perfil; 5 usuarios virtuales durante 30 segundos si falta |

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromOpenAPI -d '{
  "name": "inventory-api",
  "specUrlOrPayload": {
    "openapi": "3.0.0",
    "info": { "title": "Inventory", "version": "1" },
    "servers": [ { "url": "http://inventory.svc:8080" } ],
    "paths": { "/inventory/{sku}": { "get": {
      "operationId": "getStock",
      "parameters": [ { "name": "sku", "in": "path", "required": true, "schema": { "type": "string" } } ],
      "responses": { "200": { "description": "the stock" } }
    } } }
  }
}' | jq -c '.scenario.steps'
```

```text
[{"name":"getStock","request":{"method":"GET","path":"/inventory/{sku}","headers":{"Host":["inventory.svc:8080"]},"secure":false}}]
```

La ruta conserva su parámetro: edítala, o conviértela en plantilla, antes de iniciar el escenario. Una petición sin
`name` o `specUrlOrPayload`, una especificación que no se analiza o no tiene operaciones, o un escenario no válido,
responde `400`.

### A partir del tráfico grabado

`PUT /mockserver/loadScenario/generateFromRecording` crea un escenario a partir de las peticiones que el servidor ha
grabado, como el tráfico real que proxificó ([Grabar y reproducir](../../../guide/record-and-replay.md)): graba y luego reproduce la
forma del tráfico como carga.

| `mode` | Pasos |
| --- | --- |
| `VERBATIM` (por defecto) | uno por cada petición grabada, en orden, con su propia ruta, cabeceras y cuerpo; `maxSteps` conserva las primeras N |
| `TEMPLATIZED` | uno por cada ruta (`/inventory/42` y `/inventory/7` son una sola ruta, `GET /inventory/{id}`), las más usadas primero, cada una con su número de peticiones como `weight`, y `stepSelection: WEIGHTED`, de modo que la carga tiene la mezcla grabada |

Los demás campos son `name` (obligatorio), `requestFilter` (un matcher de peticiones: solo las peticiones que coincidan
con él), `maxSteps`, `target` (para cada paso; si no, cada petición conserva su propio destino) y `profile` (5 usuarios
virtuales durante 30 segundos si falta). Tras las ejecuciones anteriores, las peticiones de inventario grabadas dan una
ruta ponderada:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromRecording -d '{
  "name": "replay-inventory",
  "mode": "TEMPLATIZED",
  "requestFilter": { "path": "/inventory/.*" }
}' | jq -c '[.scenario.steps[] | {name, weight}], .scenario.stepSelection'
```

Un `name` ausente, un `mode` desconocido o un escenario no válido responde `400`. Cuando no se ha grabado nada, o nada
que el filtro acepte, responde `409 Conflict`: graba antes algo de tráfico.

## Observa una ejecución

`GET /mockserver/loadScenario/<name>` responde con la definición de un escenario, su estado y el estado de su
ejecución actual o última; `GET /mockserver/loadScenario` lista todos los escenarios, como `scenarios`. El estado:

| Campo | Significado |
| --- | --- |
| `state` | `LOADED`, `PENDING`, `RUNNING`, `COMPLETED` o `STOPPED` |
| `stageIndex`, `stageType`, `currentTarget` | la etapa en curso, su tipo, y los usuarios virtuales o la tasa a los que apunta ahora |
| `currentVus` | los usuarios virtuales en ejecución |
| `requestsSent`, `succeeded`, `failed` | las peticiones hasta ahora |
| `p50Millis`, `p95Millis`, `p99Millis`, `p999Millis` | percentiles de latencia |
| `droppedIterations` | iteraciones que tocaban pero no se enviaron, porque un límite las retuvo |
| `verdict`, `abortedByThreshold`, `thresholdResults`, `checkResults` | el [superado o fallido](#superar-o-fallar-una-ejecución) |
| `runId`, `startedAt`, `endedAt`, `elapsedMillis` | la ejecución |

**La latencia se cuenta desde que tocaba la iteración**, no desde que se envió su petición, de modo que el tiempo de
espera de un hueco en vuelo o del presupuesto de peticiones por segundo cuenta, como lo haría para un cliente real
esperando en una cola. Sin eso, un generador que se queda atrás en una etapa `RATE` informa de una latencia demasiado
baja y oculta la cola. Los percentiles salen de un histograma propio de la ejecución, que se mantiene con las métricas
activadas o no. Un `droppedIterations` mayor que cero significa que el escenario no sostuvo la carga que pedía.

### En el panel

La vista **Performance** del [panel](dashboard.md) hace todo esto sin JSON. Necesita `loadGenerationEnabled=true`, y
muestra el ajuste que hay que activar mientras no lo esté. Tiene dos pestañas sobre el registro:

- **Run & monitor** lista cada escenario con su estado, peticiones enviadas, tasa de errores y usuarios virtuales
  activos, con Start, Stop, Edit y Remove. Para cada escenario en ejecución muestra su etapa, el tiempo transcurrido, los
  usuarios virtuales activos, las peticiones enviadas, correctas y fallidas, la tasa de errores y el p95, y un gráfico
  de peticiones por segundo, usuarios virtuales, peticiones en vuelo y p50, p95 y p99 a lo largo de la ejecución, a
  partir de las métricas `mock_server_load_*` (necesita `metricsEnabled=true`).
- **Create / edit** construye un escenario en un formulario: tipo de plantilla, etiquetas, `maxRequests`, las etapas y
  los pasos (método, ruta, destino, cuerpo y cabeceras con plantilla, tiempo de reflexión). **Load** lo registra;
  **Load & Run** además lo inicia. Editar un escenario registrado lo vuelve a cargar en el formulario.

## Observabilidad y métricas

Cada petición que envía un paso de carga se mide en las métricas `mock_server_load_*`, que el servidor exporta de las
dos formas en que exporta sus demás métricas:

| Canal | Cómo activarlo | Cómo leerlo |
| --- | --- | --- |
| Prometheus | `metricsEnabled=true` | `GET /mockserver/metrics`, que responde `404` mientras las métricas están desactivadas |
| OpenTelemetry | `otelEndpoint` (el colector, `http://collector:4318`) y `otelMetricsEnabled=true` | se envían cada `otelMetricsExportIntervalSeconds` (60 por defecto) a cualquier backend OTLP |

Represéntalas junto a las métricas propias de tu servicio, para poder distinguir si un pico de latencia o de errores es
del inyector o del servicio. [Observabilidad](../../../guide/observability.md) configura ambos canales.

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="30ad24cf-ea8b-4889-bd6b-0acb29f81dc0",scenario="inventory-smoke",status_class="2xx",step="0"} 155.0
```

| Métrica | Tipo | Mide |
| --- | --- | --- |
| `mock_server_load_request_duration_seconds` | histogram | la latencia de cada petición, contada desde que tocaba |
| `mock_server_load_requests` | counter | peticiones completadas |
| `mock_server_load_request_bytes`, `mock_server_load_response_bytes` | counter | bytes de cuerpo enviados y recibidos |
| `mock_server_load_iterations` | counter | iteraciones completadas (etiquetas `scenario`, `run_id`) |
| `mock_server_load_checks` | counter | comprobaciones evaluadas (etiquetas `scenario`, `run_id`, `step`, `outcome`) |
| `mock_server_load_throttled` | counter | peticiones que un límite retuvo; `reason` es `inflight_cap` o `rate_limit` |
| `mock_server_load_errors` | counter | peticiones fallidas; `kind` es `timeout` (sin conexión o respuesta a tiempo), `connection` (otro fallo al obtener una respuesta), `blocked` (un destino que rechazaron las comprobaciones de reenvío, no enviado), `http_5xx` o `render` (una plantilla que no se renderizó) |
| `mock_server_load_active_vus` | gauge | usuarios virtuales en ejecución |
| `mock_server_load_inflight_requests` | gauge | peticiones a la espera de su respuesta |

Un contador aparece cuando ha contado algo, y Prometheus le añade `_total` (`mock_server_load_errors_total`). Las
métricas por petición llevan seis etiquetas:

| Etiqueta | Valor |
| --- | --- |
| `scenario` | el nombre del escenario |
| `run_id` | un UUID por cada inicio del escenario, para que las series de una ejecución queden separadas |
| `step` | el `name` del paso o, si no, su número desde 0 |
| `route` | el `name` del paso o, si no, su ruta con números y UUID como `{id}` (`/inventory/{id}`) |
| `method` | el método de la petición |
| `status_class` | `2xx`, `3xx`, `4xx`, `5xx`, o `unknown` si no hubo respuesta |

### Tus propias etiquetas

`labels` en el escenario, y en un paso (que gana para ese paso), añaden tus propias dimensiones, como un equipo o un
entorno. Prometheus fija las etiquetas de una métrica cuando se registra por primera vez, así que solo muestra los
nombres de etiqueta indicados en `loadGenerationMetricLabels`, definido al arrancar
(`MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team`); OpenTelemetry recibe todas las etiquetas como atributos:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-labelled",
  "labels": { "team": "fulfilment", "env": "staging" },
  "maxRequests": 5,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 1000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-labelled" }'
sleep 1
curl -s http://localhost:1080/mockserver/metrics | grep 'scenario="inventory-labelled"' | grep -c 'team="fulfilment"'
```

### Exemplars

Cuando la petición de un paso lleva una cabecera W3C `traceparent` válida, fija o con plantilla, el histograma de
latencia conserva su trace id como exemplar, de modo que un pico de latencia en Grafana enlaza con la traza de una
petición que forma parte de él.

### Consultas

```text
# p95 latency of each run
histogram_quantile(0.95, sum by (le, scenario, run_id) (rate(mock_server_load_request_duration_seconds_bucket[1m])))

# failed requests a second, by kind
sum by (kind) (rate(mock_server_load_errors_total[1m]))

# is a cap holding the scenario back?
sum by (reason) (rate(mock_server_load_throttled_total[1m]))
```

### El registro de eventos

`loadGenerationSuppressEventLog` (`true` por defecto) se lee y se informa, y no cambia nada: las peticiones que envía un
escenario no son entradas del registro de eventos del servidor que las envía, y una petición enviada al propio puerto
del servidor se recibe y se registra como cualquier otra.

## Límites de seguridad

La generación de carga está acotada, para que un escenario no pueda sobrecargar el servidor que lo envía ni su máquina.
Un escenario que pide más que un límite se rechaza con `400` y un mensaje que nombra el límite; los límites de envío
retienen peticiones y las cuentan como descartadas y limitadas. Sube un límite a propósito, en una instancia que no
haga nada más ([Rendimiento de la inyección de carga](../../../guide/load-injection-performance.md)).

| Límite | Propiedad | Por defecto | Cuándo se aplica |
| --- | --- | --- | --- |
| iniciar ejecuciones en absoluto | `loadGenerationEnabled` | `false` | `start` responde `403` |
| escenarios en ejecución a la vez (`PENDING` y `RUNNING`) | `loadGenerationMaxConcurrentScenarios` | 10 | `start` responde `400` |
| usuarios virtuales | `loadGenerationMaxVirtualUsers` | 50 | al registrar; el `maxVus` por defecto de una etapa `RATE` |
| tasa de llegada de una etapa `RATE` | `loadGenerationMaxRate` | 5000 por segundo | al registrar |
| etapas | `loadGenerationMaxStages` | 20 | al registrar |
| pasos | `loadGenerationMaxSteps` | 50 | al registrar |
| duración total de las etapas | `loadGenerationMaxDurationMillis` | 3 600 000 (una hora) | al registrar |
| peticiones en vuelo, por ejecución | `loadGenerationMaxInFlightRequests` | 200 | al enviar: limitadas, `inflight_cap` |
| peticiones por segundo, por ejecución | `loadGenerationMaxRequestsPerSecond` | 500 | al enviar: limitadas, `rate_limit` |

## Referencia

### Endpoints

Todos los endpoints forman parte del plano de control y exigen sus credenciales cuando la [autenticación del plano de
control](control-plane-auth.md) está activada.

| Método y ruta | Hace | Responde |
| --- | --- | --- |
| `PUT /mockserver/loadScenario` | registra un escenario, o reemplaza el del mismo nombre | `200` `{ status: "loaded", name, state }`; `400` si no es válido |
| `GET /mockserver/loadScenario` | lista todos los escenarios con su estado | `200` `{ scenarios: [ … ] }` |
| `GET /mockserver/loadScenario/<name>` | un escenario: definición, estado | `200`; `404` si no está registrado |
| `GET /mockserver/loadScenario/<name>/report` | el informe de la ejecución; `?format=junit` para JUnit XML | `200`; `404` si nunca se ejecutó |
| `PUT /mockserver/loadScenario/start` | inicia `{ name }` o `{ names: [ … ] }` | `200` con el estado de cada nombre; `403` con la generación de carga desactivada; `404` para un nombre desconocido; `400` al pasar el límite de concurrencia |
| `PUT /mockserver/loadScenario/stop` | detiene `{ name }`, `{ names }`, `{ all: true }`, o todos sin cuerpo | `200` con el estado de cada nombre |
| `DELETE /mockserver/loadScenario/<name>` | detiene y elimina un escenario | `200` |
| `DELETE /mockserver/loadScenario` | detiene y elimina todos los escenarios | `200` |
| `PUT /mockserver/loadScenario/generateFromOpenAPI` | [genera](#a-partir-de-una-especificación-openapi) y registra un escenario | `200` con el escenario; `400` |
| `PUT /mockserver/loadScenario/generateFromRecording` | [genera](#a-partir-del-tráfico-grabado) y registra un escenario | `200` con el escenario; `400`; `409` si no hay nada grabado |

### Escenario

| Campo | Obligatorio | Significado |
| --- | --- | --- |
| `name` | sí | la clave del registro; en el estado, las métricas y el log |
| `steps` | sí | los [pasos](#paso), como máximo `loadGenerationMaxSteps` |
| `profile` | sí | `stages`, o un [`shape`](#formas-con-nombre) |
| `startDelayMillis` | no | espera tras `start` antes de la primera iteración (`PENDING` mientras tanto); 0 por defecto |
| `templateType` | no | `VELOCITY` (por defecto) o `MUSTACHE`, para todos los pasos |
| `maxRequests` | no | termina la ejecución tras tantas peticiones |
| `labels` | no | [tus propias etiquetas de métricas](#tus-propias-etiquetas) |
| `thresholds`, `abortOnFail`, `abortGraceMillis` | no | [superado o fallido](#umbrales) |
| `pacing` | no | `{ mode, value }`: [ritmo](#ritmo-y-tiempo-de-reflexión) |
| `feeder` | no | `{ rows }` o `{ data, format }`, con `strategy`: [filas de datos de prueba](#alimenta-filas-de-datos-de-prueba) |
| `stepSelection` | no | `SEQUENTIAL` (por defecto) o `WEIGHTED`: [mezcla varias peticiones](#mezcla-varias-peticiones) |

### Paso

| Campo | Significado |
| --- | --- |
| `request` | la petición, como en una expectativa; `path`, `body` y los valores de cabecera son plantillas; `socketAddress` o `Host` [la dirigen](#apunta-los-pasos-a-tu-servicio) |
| `thinkTime` | `{ timeUnit, value }`: espera tras el paso |
| `name` | el nombre del paso, sus etiquetas `step` y `route` |
| `labels` | etiquetas de métricas para este paso, por encima de las del escenario |
| `captures` | `[{ name, source, expression, defaultValue }]`: [pasa un valor](#pasa-un-valor-de-un-paso-al-siguiente) |
| `checks` | `[{ source, headerName, jsonPath, comparator, value }]`: [comprueba las respuestas](#comprueba-las-respuestas) |
| `weight` | la parte del paso con `WEIGHTED`; 1 por defecto |

### Etapa

| Campo | Significado |
| --- | --- |
| `type` | `VU`, `RATE` o `PAUSE` |
| `durationMillis` | la duración de la etapa, mayor que 0 |
| `vus`; `startVus`, `endVus` | `VU`: mantener o subir |
| `rate`; `startRate`, `endRate` | `RATE`: mantener o subir, en iteraciones por segundo |
| `curve` | la forma de una subida: `LINEAR`, `QUADRATIC`, `EXPONENTIAL` |
| `maxVus` | `RATE`: el máximo de usuarios virtuales para ejecutar sus iteraciones; por defecto `loadGenerationMaxVirtualUsers` |

### Configuración

Cada propiedad es `mockserver.<name>` como propiedad del sistema y `MOCKSERVER_<NAME>` en el entorno
(`MOCKSERVER_LOAD_GENERATION_ENABLED`); [Configuración](configuration.md) recoge todas las formas de definirlas. Además
de los [límites](#límites-de-seguridad):

| Propiedad | Por defecto | Efecto |
| --- | --- | --- |
| `loadGenerationMetricLabels` | vacío | los nombres de las etiquetas de `labels` que muestra Prometheus, separados por comas; defínelo antes de la primera ejecución |
| `loadScenarioInitializationJsonPath` | vacío | un archivo JSON de escenarios que se registran al arrancar |
| `loadGenerationSuppressEventLog` | `true` | [sin efecto](#el-registro-de-eventos) |
| `metricsEnabled`, `otelEndpoint`, `otelMetricsEnabled` | desactivado | las [métricas](#observabilidad-y-métricas) |
| `sloTrackingEnabled` | `false` | registra las muestras que lee [`verifySLO`](#objetivos-de-nivel-de-servicio-durante-la-ejecución) |
