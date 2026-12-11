# Latencia de red

<!-- languages:begin -->
[English](../../../guide/network-latency.md) · [Русский](../../ru/guide/network-latency.md) · [中文](../../zh/guide/network-latency.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/network-latency.md: a4a3c183f858 -->

Cuando un servicio es lento, o lo es de vez en cuando, la primera pregunta es en qué se va el tiempo: en llegar al
servicio, en que el servicio calcule su respuesta o en la transferencia de esa respuesta. mock-server, situado en la
ruta como proxy, cronometra cada petición que reenvía y puede señalar las lentas y contarlas en sus métricas. Esta
página localiza las llamadas lentas del servicio de pedidos de [Primeros pasos con el proxy](../../../guide/proxy.md), cuyo servicio
de inventario a veces tarda casi un segundo en responder.

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true -->

```mermaid
sequenceDiagram
    accTitle: Las tres fases que mock-server cronometra en una petición reenviada
    participant M as mock-server
    participant I as Servicio de inventario
    Note over M: petición iniciada
    M->>I: TCP connect, TLS handshake
    Note over M: conexión establecida (tiempo de conexión)
    M->>I: GET /inventory/42
    Note over I: el servicio calcula su respuesta
    I-->>M: primer byte de la respuesta (tiempo hasta el primer byte)
    I-->>M: resto del cuerpo
    Note over M: respuesta recibida (tiempo total)
```

## Arrancar el servidor con la medición activada

Cada petición reenviada se cronometra; no hace falta activar nada para ello. Señalar las peticiones lentas y las
métricas de latencia son ajustes. Arranca el servidor con un umbral de 500 ms y las métricas activadas:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS=500 \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS=true \
  quay.io/oxidestack/mock-server:9.2.1
```

Para reproducir un servicio lento con el sustituto de [Primeros pasos con el proxy](../../../guide/proxy.md), dale a su respuesta un
retardo de 600 ms y envía una petición a través del proxy (la comprobación de ejemplos no tiene ningún servicio en el
puerto 8081, así que no ejecuta este bloque):

```bash nocheck
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 600 }
  }
}'
curl -s -x http://localhost:1080 http://localhost:8081/inventory/42
```

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in", "httpRequest": {"path": "/stand-in/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}", "delay": {"timeUnit": "MILLISECONDS", "value": 600}}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"path": "/stand-in/inventory/42", "headers": {"Host": ["localhost:1080"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
-->

## Ver los tiempos de cada petición

El servidor guarda un `timing` con cada respuesta reenviada, en la entrada de registro del reenvío. Recupera las
entradas de registro del tráfico y extráelo:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES&format=LOG_ENTRIES" \
  -d '{ "path": "/inventory/42" }' | jq '.[] | select(.type == "FORWARDED_REQUEST") | .httpResponse.timing'
```

```json
{
  "connectionEstablishedMillis": 1796178700561,
  "connectionTimeInMillis": 2,
  "requestStartedMillis": 1796178700559,
  "responseReceivedMillis": 1796178701164,
  "timeToFirstByteInMillis": 605,
  "totalTimeInMillis": 605
}
```

| Campo | Qué mide |
| --- | --- |
| `requestStartedMillis` | cuándo empezó el servidor el reenvío, en milisegundos desde la época Unix |
| `connectionEstablishedMillis` | cuándo estuvo lista la conexión con el servicio |
| `responseReceivedMillis` | cuándo había llegado la respuesta completa |
| `connectionTimeInMillis` | desde el inicio hasta una conexión lista: resolución de nombres, conexión TCP y, en HTTPS, el handshake TLS |
| `timeToFirstByteInMillis` | desde el inicio hasta el primer byte de la respuesta: el tiempo de conexión más lo que tardó el servicio en responder |
| `totalTimeInMillis` | desde el inicio hasta el último byte de la respuesta |

A partir de ellos se obtiene cada fase de la petición:

- **Conexión**, `connectionTimeInMillis`: los valores altos apuntan a la red, a la resolución de nombres o a un
  handshake TLS lento.
- **Espera**, `timeToFirstByteInMillis − connectionTimeInMillis`: el tiempo que el servicio dedicó antes de responder;
  aquí 603 ms, casi todo del retardo del sustituto. La lentitud dentro del servicio se ve aquí.
- **Recepción**, `totalTimeInMillis − timeToFirstByteInMillis`: la transferencia del cuerpo; los valores altos apuntan
  a una respuesta grande o a un enlace lento.

Los tiempos están en las entradas de registro (`format=LOG_ENTRIES`, también `GET /mockserver/retrieve?type=LOGS`) y en
el registro del panel. El JSON simple de `REQUEST_RESPONSES` los omite, y la exportación HAR deja vacíos los `timings`
de cada entrada (`wait`, `receive` y `send` a `0`, los demás a `-1`), así que toma las cifras de las entradas de
registro.

## Señalar las peticiones lentas

Revisar todos los tiempos en busca de los lentos es un trabajo lento. Con `slowRequestThresholdMillis` por encima de
`0`, el servidor señala cada petición reenviada cuyo tiempo total lo supera: registra una entrada `WARN`, que muestran
el panel y la recuperación del registro, y la cuenta en la métrica `mock_server_slow_requests_total` cuando las
métricas están activadas.

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=LOGS" | grep -A10 'slow forwarded request'
```

La entrada indica la petición, su tiempo y el umbral:

```text
slow forwarded request

  GET /inventory/42

 took

  605

 ms (threshold

  500

 ms)
```

El umbral es `0`, es decir, desactivado, por omisión. Se fija como variable de entorno,
`MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS`, en la línea de comandos, `-Dmockserver.slowRequestThresholdMillis=500`, o en
el archivo de propiedades, `mockserver.slowRequestThresholdMillis=500` ([Configuración](configuration.md)). Se aplica
solo a las peticiones reenviadas y a las que pasan por el proxy.

## Percentiles de latencia a partir de las métricas

Con las métricas activadas (`metricsEnabled`), `GET /mockserver/metrics` sirve métricas de Prometheus, entre ellas
histogramas de lo que tardaron las peticiones:

| Métrica | Qué cronometra |
| --- | --- |
| `mock_server_request_duration_seconds` | cada petición que atiende el servidor, simulada, reenviada o dirigida al plano de control, hasta que la respuesta se entrega para escribirla |
| `mock_server_request_transport_duration_seconds` | las mismas peticiones, desde la lectura de las cabeceras de la petición hasta la escritura del último byte de la respuesta |
| `mock_server_request_duration_by_method_seconds` | como la primera, con una etiqueta `method`; solo con `metricsRequestDurationRouteLabels` activado |
| `mock_server_slow_requests_total` | las peticiones reenviadas que superan `slowRequestThresholdMillis` |

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^mock_server_(slow_requests_total|request_duration_seconds_count)'
```

```text
mock_server_request_duration_seconds_count 7
mock_server_slow_requests_total 1.0
```

La etiqueta `method` admite solo los métodos HTTP estándar, de modo que no puede multiplicar el número de series.
Consultas para Prometheus:

```text
# percentil 95 de todas las peticiones, en una ventana de 15 minutos
histogram_quantile(0.95, rate(mock_server_request_duration_seconds_bucket[15m]))

# percentil 95 de las peticiones GET
histogram_quantile(0.95, rate(mock_server_request_duration_by_method_seconds_bucket{method="GET"}[15m]))

# peticiones reenviadas lentas por segundo, en una ventana de 5 minutos
rate(mock_server_slow_requests_total[5m])
```

[Observabilidad](../../../guide/observability.md) enumera todas las métricas y cómo recogerlas.

## En Kubernetes

Coloca el servidor en la ruta de la dependencia que quieras medir, con cualquiera de los patrones de [Proxy de caos en
Kubernetes](chaos-kubernetes.md): un Service que envía las llamadas a mock-server, que las reenvía al backend real;
`HTTP_PROXY` y `HTTPS_PROXY` en la aplicación; o un sidecar en el pod de la aplicación. Después fija el mismo entorno en
el contenedor de mock-server:

```yaml
env:
  - name: MOCKSERVER_METRICS_ENABLED
    value: "true"
  - name: MOCKSERVER_SLOW_REQUEST_THRESHOLD_MILLIS
    value: "500"
  - name: MOCKSERVER_METRICS_REQUEST_DURATION_ROUTE_LABELS
    value: "true"
```

y haz que Prometheus recoja `/mockserver/metrics`. El mismo servidor puede inyectar fallos en algunos reenvíos mientras
cronometra todos ([Pruebas de caos](chaos-testing.md)).

## Lo que la medición no muestra

El servidor trabaja en la capa HTTP y cronometra su propia conexión con el servicio. No muestra:

- lo que ocurre entre el cliente y mock-server: la medición empieza cuando el servidor reenvía;
- la resolución de nombres por separado: forma parte del tiempo de conexión;
- los paquetes: las retransmisiones, la pérdida de paquetes y la congestión requieren una captura de paquetes o una
  herramienta de análisis TCP, además de esta vista;
- el tráfico que no se le envía: el servidor cronometra solo lo que pasa por él.
