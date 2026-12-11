# Rendimiento de la inyección de carga

<!-- languages:begin -->
[English](../../../guide/load-injection-performance.md) · [Русский](../../ru/guide/load-injection-performance.md) · [中文](../../zh/guide/load-injection-performance.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/load-injection-performance.md: 27ad0cd83ba6 -->

Cuánta carga puede enviar un mock-server con sus [escenarios de carga](load-injection.md), cómo medirlo para tu propio
escenario y cómo enviar más ejecutando varias instancias en paralelo. El proyecto aún no ha publicado una cifra: la página
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) mide el servidor respondiendo peticiones, no
enviándolas. Esta página da el método.

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

| Página | Pregunta que responde |
| --- | --- |
| [Rendimiento](../../../guide/performance.md) | ¿Cuánto tráfico puede **servir** una instancia como simulación? |
| [Inyección de carga](load-injection.md) | ¿Cómo **envío** carga desde el servidor? |
| Rendimiento de la inyección de carga (esta página) | ¿Cuánta carga puede **enviar** el servidor y cómo escala? |

Los ejemplos siguen a un equipo que quiere saber cuántas peticiones por segundo aguanta un servicio de inventario en
`GET /inventory/42` y, por tanto, cuántos inyectores necesita para alcanzar su objetivo.

## Qué limita a una instancia

Una instancia envía las peticiones de su escenario hasta el primero de tres límites:

1. **Sus topes de seguridad.** Cada instancia arranca con topes bajos, para que una ejecución de carga no pueda sobrecargar
   un servidor que además responde tráfico simulado: 500 peticiones por segundo y 200 peticiones en vuelo por cada
   ejecución, 50 usuarios virtuales, una tasa de llegada de 5.000 iteraciones por segundo. Una iteración que un tope
   retiene se cuenta como descartada.
2. **Su CPU.** Con los topes elevados, el trabajo propio de la instancia de construir y enviar peticiones fija su techo.
   Comparte sus hilos de trabajo, uno por CPU, con todo lo demás que sirve.
3. **El destino o la red.** Pasado ese punto, una tasa de llegada mayor no envía más peticiones: el destino o el enlace
   intermedio se han saturado, y la prueba de carga ha encontrado lo que buscaba.

Al subir la tasa ofrecida, la tasa alcanzada la sigue hasta el techo de la instancia y luego se mantiene plana. Una
petición más pesada llega antes a su techo: un cuerpo mayor o con plantillas, varios pasos en una iteración, capturas
(captures) y alimentadores (feeders), TLS hacia el destino. La latencia real en el destino también aumenta el número de
peticiones en vuelo (`en vuelo ≈ tasa × latencia`) y con él la memoria: dimensiona el tope de peticiones en vuelo para ello.

## Mide tu propio escenario

Ejecuta tu escenario contra un destino que nunca sea el cuello de botella, lee cuántas peticiones envió una instancia y
comprueba que nada se retuvo ni falló. Aquí el servidor es su propio destino, de modo que la ejecución cabe en una
máquina: un paso se envía a su `socketAddress` si la tiene, si no al host y puerto de su cabecera `Host`, si no a
`localhost` en el puerto 80; por eso este paso nombra `localhost:1080`.
Empieza con la expectativa a la que llegarán los pasos:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Después registra un escenario que envíe `GET /inventory/42` a 20 iteraciones por segundo durante tres segundos, e
inícialo. El servidor debe ejecutarse con `loadGenerationEnabled=true` (`MOCKSERVER_LOAD_GENERATION_ENABLED=true`):

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-calibration",
  "profile": { "stages": [ { "type": "RATE", "rate": 20, "durationMillis": 3000 } ] },
  "steps": [
    { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-calibration" }'
sleep 4
```

Cuando termina, su informe trae las peticiones enviadas, los fallos, las iteraciones descartadas y la duración:

```bash
curl -s http://localhost:1080/mockserver/loadScenario/inventory-calibration/report | jq '{timing, counts}'
```

```text
{
  "timing": {
    "startedAtEpochMillis": 1796163368261,
    "endedAtEpochMillis": 1796163371264,
    "durationMillis": 3003
  },
  "counts": {
    "requestsSent": 58,
    "succeeded": 58,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  }
}
```

La tasa alcanzada es `requestsSent` dividido por `durationMillis`: aquí 58 peticiones en 3 segundos, cerca de las 20 por
segundo que pedía la etapa. Las métricas cuentan las mismas peticiones, por escenario, ruta, clase de estado y ejecución:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="89978e95-a24b-48a1-8fd5-ea96ed8a3613",scenario="inventory-calibration",status_class="2xx",step="0"} 58.0
```

`mock_server_load_throttled_total` y `mock_server_load_errors_total` aparecen cuando algo se ha retenido o ha fallado; una
ejecución limpia no tiene ninguna de las dos.

Para encontrar el techo, sube el `rate` de la etapa ejecución tras ejecución y anota cada resultado:

| Tasa ofrecida (req/s) | Tasa alcanzada (req/s) | CPU del inyector | Retenidas | Errores |
| --- | --- | --- | --- | --- |
| | | | | |

Una ejecución solo cuenta cuando `throttled` y `errors` se mantienen en cero: una ejecución con retenciones midió un tope,
no la instancia. La tasa alcanzada más alta con ambos en cero es el techo, para ese escenario, en esa máquina, con esos
núcleos.

### Mídelo bien

La ejecución anterior solo muestra las lecturas. Para una cifra sobre la que dimensionar:

- **Un destino aparte que absorba todo**: una instancia de mock-server en sus propios núcleos o en su propia máquina,
  con una expectativa que responda `200`, o una ruta `direct_response` de Envoy. Debe aceptar mucho más de lo que envían
  los inyectores, para que una línea plana sea la del inyector.
- **Topes elevados muy por encima de la tasa**, como en [Elevar los topes](#elevar-los-topes).
- **Núcleos fijados y variados**: ejecuta el inyector con `docker run --cpus 1`, luego 2, 4 y 8, y anota cada vez el
  techo y los núcleos usados. Esto te dice si conviene dar más núcleos a una instancia o ejecutar más instancias.
- **El recuento del destino contrastado**: las peticiones que recibió el destino (`mock_server_requests_received_total`
  cuando el destino es mock-server) deben igualar las que enviaron los inyectores.
- **El pool de conexiones caliente** (`forwardConnectionPoolKeepAlive=true`, más abajo), cuando la tasa es alta.
- **El mismo empaquetado que en producción**: una instancia sola en un host envía más que una que comparte el host con otras.

## Elevar los topes

Los topes son límites de seguridad, que en un inyector dedicado se fijan a propósito. Los dos primeros retienen
peticiones al enviarlas; los otros dos acotan lo que un escenario puede pedir, y un escenario que pide más se rechaza al
registrarlo:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_LOAD_GENERATION_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS=5000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_RATE=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS=2000 \
  -e MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE=true \
  quay.io/oxidestack/mock-server:9.2.1
```

| Variable de entorno | Por defecto | Qué limita |
| --- | --- | --- |
| `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | `500` | peticiones enviadas por segundo en una ejecución |
| `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | `200` | peticiones de una ejecución que esperan su respuesta a la vez |
| `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | `5000` | la tasa de llegada que puede pedir una etapa `RATE`, en iteraciones por segundo |
| `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | `50` | los usuarios virtuales que puede pedir una etapa `VU` |
| `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | `false` | no es un tope: véase más abajo |

Las peticiones al destino reutilizan conexiones del pool, pero por defecto solo se mantienen 8 conexiones inactivas por
destino, y una ejecución con cientos de peticiones en vuelo cierra el resto y abre otras nuevas. Con
`forwardConnectionPoolKeepAlive=true` el pool conserva hasta `forwardConnectionPoolMaxTotalPerKey` (2.000), de modo que
una ejecución de tasa alta dedica su tiempo a enviar, no a conectar. El coste es que quedan abiertas muchas conexiones al
destino. [Inyección de carga](load-injection.md) recoge todas las propiedades de carga.

## Enviar más con varias instancias

Una instancia envía solo su propia carga: ninguna instancia coordina a otra. Para enviar más de lo que puede una
instancia, ejecuta N instancias con el mismo escenario contra el mismo destino, inícialas a la vez y suma sus métricas en
Prometheus:

```mermaid
flowchart TD
    accTitle: Varios inyectores, iniciados a la vez, envían carga a un destino y Prometheus los consulta
    Y[Tu script] -->|PUT /mockserver/loadScenario/start| I1[injector-0]
    Y -->|PUT /mockserver/loadScenario/start| I2[injector-1]
    Y -->|PUT /mockserver/loadScenario/start| I3[injector-2]
    I1 -->|GET /inventory/42| T[inventory.svc]
    I2 -->|GET /inventory/42| T
    I3 -->|GET /inventory/42| T
    P[Prometheus] -->|GET /mockserver/metrics| I1
    P --> I2
    P --> I3
```

Las instancias no comparten nada, así que no necesitan clustering. Lanzarlas a la vez y sumar sus métricas es tarea de tu
despliegue: Docker Compose, un Deployment de Kubernetes o un Job.

### Desplegar los inyectores

Con Docker Compose, define un servicio `injector` con el entorno anterior y escálalo:

```sh
docker compose up -d --scale injector=8
```

Con el chart de Helm del proyecto, define el número de réplicas y da el entorno en `app.extraEnv` ([Kubernetes](kubernetes.md)):

```sh
helm upgrade --install injectors oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set replicaCount=8 \
  --set 'app.extraEnv[0].name=MOCKSERVER_LOAD_GENERATION_ENABLED' --set-string 'app.extraEnv[0].value=true' \
  --set 'app.extraEnv[1].name=MOCKSERVER_METRICS_ENABLED' --set-string 'app.extraEnv[1].value=true' \
  --set 'app.extraEnv[2].name=MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND' --set-string 'app.extraEnv[2].value=100000' \
  --set 'app.extraEnv[3].name=MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS' --set-string 'app.extraEnv[3].value=5000' \
  --set 'app.extraEnv[4].name=MOCKSERVER_LOAD_GENERATION_MAX_RATE' --set-string 'app.extraEnv[4].value=100000' \
  --set 'app.extraEnv[5].name=MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS' --set-string 'app.extraEnv[5].value=2000'
```

### Iniciarlas a la vez

Registra el mismo escenario en cada instancia y luego inícialas todas a la vez. Un `startDelayMillis` en el escenario
retrasa la primera iteración de cada ejecución el mismo tiempo tras su inicio, lo que absorbe el tiempo que tarda el
bucle en llegar a la última instancia. Un paso con `socketAddress` se envía a ese host y puerto, y su cabecera `Host`
nombra el servicio:

```bash nocheck
INJECTORS="http://injector-0:1080 http://injector-1:1080 http://injector-2:1080"

SCENARIO='{
  "name": "inventory-peak",
  "startDelayMillis": 2000,
  "profile": { "stages": [ { "type": "RATE", "rate": 4000, "durationMillis": 120000 } ] },
  "steps": [
    {
      "request": {
        "method": "GET",
        "path": "/inventory/42",
        "headers": { "Host": ["inventory.svc:8080"] },
        "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
      }
    }
  ]
}'

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario" -d "$SCENARIO" > /dev/null
done

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario/start" -d '{ "name": "inventory-peak" }' > /dev/null &
done
wait
```

(Los hosts son los de un clúster, por lo que la comprobación de los ejemplos no lo ejecuta.)

### Sumar las métricas

Cada inicio recibe un `run_id` nuevo, de modo que las series de cada instancia quedan separadas en Prometheus, y
sumarlas da el total:

```text
# todos los inyectores juntos, peticiones por segundo
sum(rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# una serie por inyector
sum by (run_id) (rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# debe seguir en 0: un inyector retenido por sus topes
sum(rate(mock_server_load_throttled_total{scenario="inventory-peak"}[1m]))
```

Lee junto a ellas las métricas del propio destino: el total de los inyectores es lo enviado, el del destino lo que absorbió.
[Inyección de carga](load-injection.md) recoge todas las métricas y etiquetas de carga.

### Cuántas instancias

Una vez que has medido la tasa `R` de una instancia para tu escenario, desplegada como la desplegarás:

```text
instances ≈ target rate / R
```

Para 100.000 peticiones por segundo y una `R` de 20.000, son cinco instancias. Repártelas entre las máquinas necesarias
para que ningún host se sature, vigila el total anterior y añade instancias hasta que alcance el objetivo. Haz la prueba
de escalado una vez con 1, 2, 4 y 8 instancias y compara el total con N veces la tasa de una instancia: donde quede por
debajo, un recurso compartido (los núcleos del host, su red, el destino) está lleno, y más instancias corresponden a
otras máquinas.

## Siguientes pasos

| Para | Lee |
| --- | --- |
| escribir escenarios, etapas, pasos y umbrales | [Inyección de carga](load-injection.md) |
| ver cuánto tráfico sirve el servidor como simulación | [Rendimiento](../../../guide/performance.md) |
| ejecutar el servidor como clúster tras un balanceador de carga | [Despliegue centralizado](centralised-deployment.md) |
| añadir fallos al destino mientras está bajo carga | [Pruebas de caos](chaos-testing.md) |
