# Detección de deriva

<!-- languages:begin -->
[English](../../../guide/drift-detection.md) · [Русский](../../ru/guide/drift-detection.md) · [中文](../../zh/guide/drift-detection.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/drift-detection.md: 97d490bef07b -->

Un mock es una copia de lo que un servicio respondió cuando alguien lo anotó. Cuando el servicio cambia (un campo
renombrado, un número convertido en cadena) y el mock no, tus pruebas siguen pasando contra una respuesta que el
servicio ya no da. mock-server detecta esta **deriva** (drift) siempre que reenvía una petición al servicio real para la
que también tienes una respuesta simulada: compara ambas y registra cada diferencia. Una segunda comprobación compara
dos conjuntos de expectativas sin conexión, para que una compilación falle con ella.

Los ejemplos siguen un servicio de pedidos. Un conjunto de pruebas simula `GET /orders/7`; el mismo servidor también
reenvía esa petición al servicio real:

```mermaid
sequenceDiagram
    accTitle: Cómo se detecta la deriva
    accDescr: Una petición se reenvía al servicio real; mock-server compara su respuesta con la respuesta simulada para la misma petición y registra las diferencias.
    participant C as Cliente
    participant M as mock-server
    participant S as Servicio de pedidos real
    C->>M: GET /orders/7
    M->>S: GET /orders/7 (reenviada)
    S-->>M: 200, {"id": "7", "carrier": "DHL"}
    M-->>C: 200, la respuesta real
    Note over M: se compara con la respuesta simulada {"id": 7, "eta": ...}, en segundo plano
    C->>M: GET /mockserver/drift
    M-->>C: $.id integer pasó a string, $.eta eliminado, $.carrier añadido
```

## Ver en qué se diferencia el servicio real de tus mocks

La detección de deriva no requiere configurar nada. El servidor necesita dos expectativas para la misma petición: una
que la reenvía al servicio real y responde, y otra que la responde con una respuesta (`httpResponse`), que es el mock
que se comprueba. El reenvío necesita la prioridad más alta, para que sea él quien responda.

Aquí el mock se escribió cuando el `id` de un pedido era un número y tenía un `eta`; una tercera expectativa hace las
veces del servicio real en esta página y responde a la petición reenviada como lo hace hoy el servicio:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '[
  {
    "id": "order-7-mock",
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["1"] },
      "body": { "type": "JSON", "json": { "id": 7, "status": "shipped", "eta": "2026-12-03" } }
    }
  },
  {
    "id": "orders-forward",
    "priority": 10,
    "httpRequest": { "method": "GET", "path": "/orders/7" },
    "httpOverrideForwardedRequest": { "requestOverride": { "path": "/live/orders/7" } }
  },
  {
    "id": "orders-live",
    "httpRequest": { "path": "/live/orders/7" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"], "X-Api-Version": ["2"] },
      "body": { "type": "JSON", "json": { "id": "7", "status": "shipped", "carrier": "DHL" } }
    }
  }
]'
```

Envía la petición. Se reenvía, y la respuesta que recibe el cliente es la real:

```bash
curl -s http://localhost:1080/orders/7
```

La comparación se ejecuta en segundo plano, una vez enviada la respuesta, así que nunca ralentiza una petición. Luego
pregunta qué encontró:

<!-- tabs -->

**Java**

```java
String drift = mockServer.retrieveDrift();
```

**JavaScript**

```javascript
const { count, drifts } = await mockServer.retrieveDrift();
```

**Python**

```python
report = mock_server.retrieve_drift()
print(report["count"], report["drifts"])
```

**REST API**

```bash
sleep 1
curl -s http://localhost:1080/mockserver/drift
```

<!-- /tabs -->

```json
{
  "count" : 4,
  "drifts" : [ {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }, {
    "confidence" : 0.95,
    "driftType" : "SCHEMA_FIELD_REMOVED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "string",
    "field" : "$.eta"
  }, {
    "actualValue" : "string",
    "confidence" : 0.9,
    "driftType" : "SCHEMA_FIELD_ADDED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "field" : "$.carrier"
  }, {
    "actualValue" : "2",
    "confidence" : 0.85,
    "driftType" : "HEADER_CHANGED",
    "epochTimeMs" : 1796178532128,
    "expectationId" : "order-7-mock",
    "expectedValue" : "1",
    "field" : "header.x-api-version"
  } ]
}
```

Cada registro nombra el mock (`expectationId`) y el campo. El mock `order-7-mock` necesita `id` como cadena, sin `eta`
y probablemente con un `carrier`. Una petición que coincide con varios mocks se compara con cada uno de ellos.

### Leer los registros

Acota la lista a un mock con `expectationId`; entonces devuelve todos los registros de ese mock, los más antiguos
primero. Sin él, la lista contiene los registros más recientes primero, `limit` de ellos (por defecto `50`, como
máximo `500`):

```bash
curl -s "http://localhost:1080/mockserver/drift?expectationId=order-7-mock"
```

```bash
curl -s "http://localhost:1080/mockserver/drift?limit=10"
```

El servidor guarda como máximo 1000 registros, en memoria; pasado ese límite, los más antiguos salen primero.

### Borrar los registros

<!-- tabs -->

**Java**

```java
mockServer.clearDrift();
```

**JavaScript**

```javascript
await mockServer.clearDrift();
```

**Python**

```python
mock_server.clear_drift()
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/drift/clear
```

<!-- /tabs -->

Un restablecimiento del servidor (`PUT /mockserver/reset`) también los borra.

## Qué cuenta como deriva

| `driftType` | La respuesta real, comparada con el mock | `confidence` |
| --- | --- | --- |
| `STATUS` | tiene otro estado | 1.0 |
| `SCHEMA_FIELD_ADDED` | tiene un campo JSON que el mock no tiene | 0.9 |
| `SCHEMA_FIELD_REMOVED` | carece de un campo JSON que el mock tiene | 0.95 |
| `SCHEMA_TYPE_CHANGED` | tiene un campo JSON de otro tipo | 0.95 |
| `HEADER_ADDED` | tiene una cabecera que el mock no tiene | 0.9 |
| `HEADER_REMOVED` | carece de una cabecera que el mock tiene | 0.9 |
| `HEADER_CHANGED` | tiene otro valor para una cabecera | 0.85 |
| `PERFORMANCE` | es más lenta que el umbral ([más abajo](#señalar-un-servicio-más-lento)) | 0.8 |

Los cuerpos se comparan por forma, no por datos: para los tres tipos `SCHEMA_`, `expectedValue` y `actualValue` son
tipos JSON (`string`, `integer`, `number`, `boolean`, `object`, `array`), de modo que `{"id": 7}` frente a `{"id": 8}`
no es deriva, y frente a `{"id": "7"}` es `SCHEMA_TYPE_CHANGED`. Las cabeceras que difieren en cada respuesta (`date`,
`x-request-id`, `content-length`, `transfer-encoding`, `connection`, `keep-alive`, `server`) no se comparan. Un mock que
no nombra ningún `Content-Type` mientras el servicio envía uno recibe un `HEADER_ADDED` para `header.content-type`.

## Recibir una alerta cuando aparece deriva

En lugar de preguntar, haz que el servidor envíe cada deriva a una URL en cuanto la encuentra: un trabajo de CI, un bot
de chat, un sistema de alertas. Configúralo al arrancar el servidor:

```sh nocheck
mock-server run -p 1080 \
  -Dmockserver.driftAlertWebhookEnabled=true \
  -Dmockserver.driftAlertWebhookUrl=https://hooks.example.com/mock-drift \
  -Dmockserver.driftAlertSeverityThreshold=WARNING
```

Cada deriva igual o superior al umbral se envía como un `POST` con un cuerpo JSON:

```json
{
  "event" : "mockserver.drift.alert",
  "epochTimeMs" : 1796178540336,
  "severity" : "BREAKING",
  "drift" : {
    "actualValue" : "string",
    "confidence" : 0.95,
    "driftType" : "SCHEMA_TYPE_CHANGED",
    "epochTimeMs" : 1796178540335,
    "expectationId" : "order-7-mock",
    "expectedValue" : "integer",
    "field" : "$.id"
  }
}
```

Las gravedades, de más a menos grave, son `BREAKING`, `WARNING` e `INFORMATIONAL`; el umbral por defecto, `BREAKING`,
envía las menos. Sin [análisis semántico](#hacer-que-un-llm-juzgue-cada-deriva), la gravedad sigue al tipo: un cambio de
estado y un campo eliminado o con otro tipo son `BREAKING`, una cabecera eliminada o modificada y un servicio más lento
`WARNING`, un campo o cabecera añadidos `INFORMATIONAL`. La misma deriva (mismo mock, tipo y campo) se envía como máximo
una vez por `driftAlertCooldownMillis` (por defecto 60 segundos), de modo que una deriva que se repite en cada petición
no inunda el destino. El envío es de mejor esfuerzo: un destino que falla o se cuelga no afecta ni a la detección ni a
ninguna respuesta.

## Hacer que un LLM juzgue cada deriva

Con un backend de LLM en tiempo de ejecución configurado ([simulación de respuestas con LLM](llm-response-mocking.md)),
establece `driftSemanticAnalysisEnabled=true` y cada registro de deriva gana un `semanticSeverity` (`BREAKING`,
`WARNING` o `INFORMATIONAL`) y una `semanticExplanation` de una frase, con las palabras del LLM, por ejemplo:

```json
{
  "driftType" : "SCHEMA_FIELD_REMOVED",
  "field" : "$.eta",
  "expectedValue" : "string",
  "semanticSeverity" : "BREAKING",
  "semanticExplanation" : "Clients that show a delivery date read eta, which the service no longer returns."
}
```

El servidor envía al LLM la deriva y ambos cuerpos, con los secretos ocultados y cada cuerpo recortado a sus primeros
200 caracteres. Cuando el LLM no está disponible o falla, el registro se guarda sin esos dos campos. Las alertas usan
entonces la gravedad del LLM.

## Señalar un servicio más lento

Establece `driftResponseTimeThresholdMs` en un número de milisegundos, y el servidor guarda los últimos 100 tiempos de
respuesta de cada expectativa y registra una deriva `PERFORMANCE`, con el campo `p95_response_time_ms`, cuando su
percentil 95 lo supera. `0`, el valor por defecto, lo desactiva.

## Hacer fallar una compilación cuando cambian las expectativas

Las comprobaciones anteriores necesitan tráfico real. `PUT /mockserver/baseline/compare` compara en cambio dos
conjuntos de expectativas: un `baseline` que confirmaste en el repositorio y un conjunto `current` o, sin él, las
expectativas activas del servidor. Responde `200` con lo que se añadió, eliminó y cambió:

```bash
curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{
  "baseline": [
    { "httpRequest": { "method": "GET", "path": "/orders/7/" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": 7, "status": "shipped" } } } },
    { "httpRequest": { "method": "DELETE", "path": "/orders/7" },
      "httpResponse": { "statusCode": 204 } }
  ],
  "current": [
    { "httpRequest": { "method": "GET", "path": "/orders/7" },
      "httpResponse": { "statusCode": 200, "body": { "type": "JSON", "json": { "id": "7", "status": "pending" } } } },
    { "httpRequest": { "method": "POST", "path": "/orders" },
      "httpResponse": { "statusCode": 201 } }
  ]
}'
```

```json
{
  "added" : [ { "key" : "POST /orders" } ],
  "changed" : [ {
    "key" : "GET /orders/7",
    "responseDiffs" : [ {
      "actualValue" : "string",
      "diffType" : "CHANGED",
      "expectedValue" : "number",
      "field" : "response.body.id"
    } ]
  } ],
  "hasDrift" : true,
  "removed" : [ { "key" : "DELETE /orders/7" } ]
}
```

- **Emparejamiento.** Las expectativas se emparejan por método y ruta: el método en mayúsculas, una barra final
  eliminada (`/` solo se mantiene), de modo que `GET /orders/7/` y `GET /orders/7` son una sola.
- **Qué difiere.** Un campo JSON añadido, eliminado o de otro tipo; otro estado; una cabecera añadida, eliminada o
  modificada; cualquier cambio en la petición (método, ruta, cabeceras, parámetros de consulta, cuerpo). Otro valor del
  mismo tipo JSON no es deriva, por eso que `status` pase de `shipped` a `pending` no aparece. Un cuerpo que no es JSON
  se compara como texto.
- **La respuesta.** `hasDrift` es `true` cuando algo difiere. `added` y `removed` contienen el `key` de cada
  expectativa; `changed` añade `requestDiffs` y `responseDiffs`, cada diferencia con un `field`, un `diffType`
  (`ADDED`, `REMOVED`, `CHANGED`) y `expectedValue` y `actualValue`.
- **Errores.** Un cuerpo vacío, que no es JSON o que no tiene un array `baseline` se rechaza con `400`:

  ```bash status=400
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d '{}'
  ```

En una canalización, confirma el archivo de expectativas junto a las pruebas, ejecuta el conjunto contra el servidor,
compara después el archivo confirmado con lo que tiene el servidor y falla ante la deriva:

```sh nocheck
jq '{ baseline: . }' baseline-expectations.json |
  curl -s -X PUT http://localhost:1080/mockserver/baseline/compare -d @- |
  jq -e '.hasDrift == false'
```

`jq -e` termina con código distinto de cero cuando la comparación encontró deriva. La comprobación de ejemplos no
ejecuta este bloque, porque lee un archivo tuyo.

## Deriva de una conversación LLM grabada

Esta página trata de mocks HTTP. Una conversación LLM grabada (un cassette) se comprueba contra el proveedor real con
la herramienta MCP `detect_llm_drift`, que necesita un backend de LLM en tiempo de ejecución y encaja en una
canalización programada más que en cada commit ([herramientas MCP](mcp-tools.md)).

## Referencia

| Propiedad | Por defecto | Significado |
| --- | --- | --- |
| `driftDetectionEnabled` | `true` | Comparar las respuestas reenviadas con los mocks coincidentes. `false` omite la comparación y su pequeño coste por petición. |
| `driftSampleRate` | `1.0` | La proporción de respuestas reenviadas que se comparan, de `0.0` a `1.0`. Cuando las respuestas llegan más rápido de lo que se pueden comparar, el exceso se omite y se cuenta en la métrica `mock_server_dropped_drift_analyses`. |
| `driftResponseTimeThresholdMs` | `0` | El tiempo de respuesta p95 por encima del cual se registra una deriva `PERFORMANCE`; `0` es desactivado. |
| `driftSemanticAnalysisEnabled` | `false` | Hacer que el backend de LLM juzgue cada deriva. |
| `driftAlertWebhookEnabled` | `false` | Enviar cada deriva a `driftAlertWebhookUrl`. |
| `driftAlertWebhookUrl` | vacío | Adónde van las alertas; vacío no envía ninguna. |
| `driftAlertSeverityThreshold` | `BREAKING` | La deriva menos grave que se envía. |
| `driftAlertCooldownMillis` | `60000` | Cuánto espera la misma deriva antes de enviarse de nuevo. |

Cada una se establece como variable de entorno (`MOCKSERVER_DRIFT_SAMPLE_RATE` y así sucesivamente), como opción
`-Dmockserver.<name>=` o como línea del archivo de propiedades ([Configuración](configuration.md)).

| Endpoint | Hace |
| --- | --- |
| `GET /mockserver/drift` | lista los registros de deriva; `?expectationId=`, `?limit=` |
| `PUT /mockserver/drift/clear` | los borra, respondiendo `{"status":"cleared"}` |
| `PUT /mockserver/baseline/compare` | compara dos conjuntos de expectativas |

## Adónde ir después

| Para | Lee |
| --- | --- |
| comprobar un servicio contra su especificación OpenAPI | [Pruebas de contrato](contract-testing.md) |
| grabar el servicio real y convertir sus respuestas en mocks | [Grabar y reproducir](record-and-replay.md) |
| exportar y verificar contratos Pact | [Pact](pact.md) |
