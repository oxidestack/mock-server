# Control del reloj

<!-- languages:begin -->
[English](../../../guide/clock-control.md) · [Русский](../../ru/guide/clock-control.md) · [中文](../../zh/guide/clock-control.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/clock-control.md: ae8208bd9234 -->

Una respuesta que lleva la hora actual, o una expectativa que deja de responder pasados unos minutos, hacen que una prueba
dependa del momento en que se ejecuta. El reloj del servidor puede detenerse en el instante que elijas y adelantarse bajo
demanda, de modo que una prueba así obtiene las mismas respuestas cada vez y no tiene que esperar a que pasen los minutos.

Los ejemplos de esta página simulan el servicio de promociones de una tienda. Una promoción responde con la hora en que se
comprobó y el fin de su validez, un día después; una venta flash dura solo cinco minutos. La prueba detiene el reloj un
minuto antes de la medianoche del 31 de marzo de 2026.

```mermaid
stateDiagram-v2
    accTitle: El reloj del servidor corre en tiempo real hasta que se congela
    accDescr: Freeze detiene el reloj en un instante; advance adelanta un reloj detenido y detiene antes uno en marcha; reset lo devuelve al tiempo real.
    [*] --> Real: el servidor arranca
    Real --> Frozen: freeze
    Real --> Frozen: advance (lo detiene ahora y luego lo adelanta)
    Frozen --> Frozen: freeze otra vez, o advance
    Frozen --> Real: restablecer el reloj
```

## Congelar el reloj

Congélalo en un instante, escrito en ISO-8601. Sin instante, se detiene en el momento en que llega la petición.

<!-- tabs -->

**Java**

```java
import java.time.Instant;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.freezeClock(Instant.parse("2026-03-31T23:59:00Z"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.freezeClock('2026-03-31T23:59:00Z');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.freeze_clock("2026-03-31T23:59:00Z")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "freeze",
  "instant": "2026-03-31T23:59:00Z"
}'
```

<!-- /tabs -->

El servidor responde con la hora que muestra ahora su reloj:

```text
{
  "status" : "freeze",
  "currentInstant" : "2026-03-31T23:59:00Z",
  "currentEpochMillis" : 1775001540000
}
```

Una [plantilla de respuesta](../../../guide/response-templates.md) lee el reloj detenido. Esta expectativa responde con la hora de la
comprobación y una validez de un día a partir de ella:

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/promotions/42" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{\"statusCode\": 200, \"body\": {\"sku\": \"42\", \"checkedAt\": \"$!now_iso_8601\", \"validUntil\": \"$dates.plusDays(1)\"}}"
  }
}'
```

Por muchas veces que se ejecute la prueba, la respuesta es la misma:

```bash
curl -s http://localhost:1080/promotions/42
```

```text
{
  "sku" : "42",
  "checkedAt" : "2026-03-31T23:59:00Z",
  "validUntil" : "2026-04-01T23:59:00Z"
}
```

## Adelantarlo

La venta flash es una expectativa que vive cinco minutos. Su tiempo de vida se cuenta con el reloj del servidor, desde el
instante en que se creó. Envíala como cualquier expectativa (`PUT /mockserver/expectation`):

```json expectation
{
  "httpRequest": { "path": "/promotions/flash-sale" },
  "httpResponse": { "body": "20% off everything" },
  "timeToLive": { "timeUnit": "MINUTES", "timeToLive": 5 }
}
```

Mientras el reloj está parado, la venta sigue activa:

```bash
curl -s http://localhost:1080/promotions/flash-sale
```

En lugar de esperar, adelanta el reloj seis minutos. El avance se da en milisegundos en la API REST y en los clientes de Node
y Python, y como `Duration` en Java:

<!-- tabs -->

**Java**

```java
import java.time.Duration;

mockServer.advanceClock(Duration.ofMinutes(6));
```

**JavaScript**

```javascript
await mockServer.advanceClock(6 * 60 * 1000);
```

**Python**

```python
mock_server.advance_clock(6 * 60 * 1000)
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{
  "action": "advance",
  "durationMillis": 360000
}'
```

<!-- /tabs -->

```text
{
  "status" : "advance",
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000
}
```

La venta ha terminado, y las fechas de la promoción han avanzado con el reloj:

```bash status=404,200
curl -s -i http://localhost:1080/promotions/flash-sale
curl -s http://localhost:1080/promotions/42
```

Un avance sobre un reloj en marcha lo detiene primero en la hora actual y luego lo adelanta, así que el reloj queda
congelado después en ambos casos.

## Preguntar qué hora tiene el servidor

Leer el reloj indica si está congelado:

<!-- tabs -->

**Java**

```java
String clock = mockServer.clockStatus();
```

**JavaScript**

```javascript
const clock = await mockServer.clockStatus();
```

**Python**

```python
clock = mock_server.clock_status()
```

**REST API**

```bash
curl -s http://localhost:1080/mockserver/clock
```

<!-- /tabs -->

```text
{
  "currentInstant" : "2026-04-01T00:05:00Z",
  "currentEpochMillis" : 1775001900000,
  "frozen" : true
}
```

El cliente Java devuelve este JSON como cadena; los clientes de Node y Python lo devuelven ya analizado.

## De vuelta al tiempo real

<!-- tabs -->

**Java**

```java
mockServer.resetClock();
```

**JavaScript**

```javascript
await mockServer.resetClock();
```

**Python**

```python
mock_server.reset_clock()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/clock -d '{ "action": "reset" }'
```

<!-- /tabs -->

La respuesta lleva `"status" : "reset"` y la hora real.

> [!WARNING]
> [Restablecer el servidor](clearing-and-resetting.md) deja el reloj como está. Una prueba que congela el reloj lo
> restablece ella misma al terminar; si no, la siguiente prueba en el mismo servidor se ejecuta con la hora congelada.

## Qué gobierna el reloj

El reloj del servidor es la hora para:

- los ayudantes de fecha y hora de las [plantillas de respuesta](../../../guide/response-templates.md): `now`, `now_iso_8601`,
  `now_epoch`, `now_rfc_1123` y `dates`;
- el tiempo de vida de las [expectativas](creating-expectations.md): una expectativa creada con el reloj congelado caduca
  cuando el reloj se adelanta más allá de su fin, y nunca mientras el reloj está parado;
- el cortacircuitos de las peticiones reenviadas y los temporizadores de los experimentos de [caos](chaos-testing.md).

Todo lo demás conserva el tiempo real: las marcas de tiempo de las peticiones registradas y del registro de eventos, y los
tokens y aserciones que emiten los proveedores de identidad simulados ([OAuth2 y OIDC](../../../guide/oauth2.md), [SAML](../../../guide/saml.md)).

El reloj es uno por servidor. Dos servidores iniciados en un mismo proceso de prueba tienen cada uno el suyo, así que
congelar uno deja el otro en marcha.

## Referencia

### `PUT /mockserver/clock`

| Campo | Se usa con | Significado |
| --- | --- | --- |
| `action` | todos | `freeze`, `advance` o `reset` |
| `instant` | `freeze` | el instante ISO-8601 en el que detenerse, como `2026-03-31T23:59:00Z`; la hora actual si se omite |
| `durationMillis` | `advance` | cuánto adelantar el reloj, un número positivo de milisegundos |

La respuesta es `200` con `status` (la acción), `currentInstant` y `currentEpochMillis`. Una petición que el servidor no puede
usar recibe `400` con un `error`:

| Petición | `error` |
| --- | --- |
| una `action` desconocida | `unknown action 'rewind', must be one of: freeze, advance, reset` |
| un `instant` que no es ISO-8601 | `invalid 'instant' value, must be ISO-8601 format (e.g. 2024-01-01T00:00:00Z)` |
| `advance` sin un `durationMillis` positivo | `'durationMillis' must be a positive number` |

### `GET /mockserver/clock`

`200` con `currentInstant`, `currentEpochMillis` y `frozen`. Ambas llamadas necesitan las
[credenciales del plano de control](control-plane-auth.md) cuando están activadas.

### Las llamadas en cada cliente

| Cliente | Congelar | Adelantar | Restablecer | Leer |
| --- | --- | --- | --- | --- |
| Java | `freezeClock(Instant)`, `freezeClock()` | `advanceClock(Duration)` | `resetClock()` | `clockStatus()` |
| JavaScript | `freezeClock(instant?)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
| Python, Ruby | `freeze_clock(instant=None)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| Go | `FreezeClock(instant)`, `""` para ahora | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| .NET | `FreezeClock(instant?)` | `AdvanceClock(millis)` | `ResetClock()` | `ClockStatus()` |
| Rust | `freeze_clock(Option<&str>)` | `advance_clock(millis)` | `reset_clock()` | `clock_status()` |
| PHP | `freezeClock(?string)` | `advanceClock(millis)` | `resetClock()` | `clockStatus()` |
