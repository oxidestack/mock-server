# Operaciones

<!-- languages:begin -->
[English](../../../guide/operations.md) · [Русский](../../ru/guide/operations.md) · [中文](../../zh/guide/operations.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/operations.md: dfa621844dae -->

Lo que conviene saber cuando el servidor funciona para un equipo o en un pipeline y no en un portátil: el contenedor,
sus sondas, la memoria, los registros, las métricas, los certificados, los plugins, los clústeres y la parada. Cada
sección enlaza con los ajustes que usa en [Configuración](configuration.md).

## El contenedor

La imagen `quay.io/oxidestack/mock-server:9.4.0` ([Instalación](installation.md)) se construye `FROM scratch`: un único
binario estático, sin shell ni gestor de paquetes. `docker exec <name> sh` no funciona, y
`docker exec <name> /mock-server healthcheck` sí. Se ejecuta como el usuario `65532:65532`, escucha en el puerto 1080
(`SERVER_PORT=1080`) y lee `mockserver.properties` de `/config`, un directorio en el que ese usuario puede escribir.

Monte la configuración y las expectativas en solo lectura e indique al servidor dónde están:

```bash nocheck
docker run -d --rm --name inventory-mock -p 1080:1080 --memory=1g \
  -v "$PWD/mocks:/mocks:ro" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/mocks/inventory.json \
  quay.io/oxidestack/mock-server:9.4.0
```

## Salud y disponibilidad

```mermaid
sequenceDiagram
    accTitle: Cómo comprueba el orquestador el servidor
    participant O as Orquestador
    participant M as mock-server
    O->>M: PUT /mockserver/status (liveness)
    M-->>O: 200 y los puertos enlazados
    O->>M: GET /mockserver/ready (readiness)
    M-->>O: 503 hasta que terminen los inicializadores, luego 200
```

- **Liveness:** `PUT /mockserver/status` responde `200` con la versión y los puertos en que escucha. El `HEALTHCHECK` de
  la imagen ejecuta `mock-server healthcheck`, que lo envía a `localhost` en el primer puerto de
  `MOCKSERVER_SERVER_PORT`, o si no de `SERVER_PORT`, o si no 1080, y termina con `0` ante un `200`. Para una sonda que
  solo puede enviar `GET`, defina [`livenessHttpGetPath`](configuration.md).
- **Readiness:** `GET /mockserver/ready` responde `503` hasta que los
  [inicializadores](configuration.md) han terminado, y luego `200`.
- **Esperar en el registro:** la línea `started on port: 1080` se imprime cuando el servidor escucha, que es lo que busca
  la estrategia de espera por registro de Testcontainers.

```bash
curl -s http://localhost:1080/mockserver/ready
```

```text
{"status":"READY"}
```

```bash
curl -s -X PUT http://localhost:1080/mockserver/status
```

```text
{
  "artifactId" : "mockserver-core",
  "gitHash" : "98be534e",
  "groupId" : "org.mock-server",
  "ports" : [ 1080 ],
  "version" : "9.4.0"
}
```

## Memoria

La memoria residente crece unos 4,6 KiB por cada entrada que conserva el registro de eventos, así que el ajuste que la
acota es [`maxLogEntries`](configuration.md). Su valor por defecto se calcula a partir del límite de memoria del
contenedor, con un máximo de 250 000 entradas: dé siempre un límite al contenedor y fije `MOCKSERVER_MAX_LOG_ENTRIES`
en lo que ese límite permita.
[`maxEventLogSizeInBytes`](configuration.md)
expulsa según una estimación del cuerpo y las cabeceras de cada entrada, no según la memoria que retiene el proceso. La
[guía de ajuste de memoria](configuration.md) tiene valores de partida; la página de
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) tiene las mediciones, con su máquina y su carga.
El binario reserva memoria con mimalloc, porque el asignador propio de la compilación estática con musl toma un único
bloqueo global.

## Registro

Qué eventos se registran lo fijan [`logLevel`](configuration.md) (`MOCKSERVER_LOG_LEVEL`, `-l`) y
[`logLevelOverrides`](configuration.md). Cada línea de la consola lleva una marca de tiempo UTC, el nivel, un target y
el puerto:

```text
2026-12-01T22:19:45.889312Z  INFO mock_server::server: port=1080 started on port: 1080
```

`RUST_LOG` filtra por target, por ejemplo `RUST_LOG=mock_server=info,mock_server::matching=off`; no se leen archivos de
configuración del registro. La consola es independiente del registro de eventos que devuelve
`PUT /mockserver/retrieve?type=LOGS` y que lee la verificación ([Depuración](debugging.md)). Una línea de consola cita
como máximo los primeros 64 KiB del cuerpo de una petición y 128 KiB de una expectativa, seguidos de su longitud
completa; el registro de eventos los conserva enteros.

## Métricas

Active [`metricsEnabled`](configuration.md) y consulte `GET /mockserver/metrics`, o envíe las mismas series por
[OTLP](configuration.md) o por
[Prometheus remote write](configuration.md). Las series cubren el proceso, la compilación, el runtime asíncrono, el
servidor HTTP, las conexiones, el pool de reenvío y los contadores propios del servidor. `grafana/` contiene dos paneles
de Grafana construidos sobre ellas, uno para el servidor y otro para la inyección de carga;
`scripts/verify-otlp-metrics.sh` decodifica una exportación OTLP para comprobarla. [Observabilidad](observability.md)
lista las series.

## Certificados

Los certificados que el servidor presenta para HTTPS están firmados por su CA incluida, cuya clave es pública: está bien
en un portátil, no para nada compartido. `mock-server run --proxy-setup` (o `MOCKSERVER_PROXY_SETUP=true`) genera una CA
propia e imprime las líneas para que los clientes confíen en ella; [Configuración de TLS](configuration.md) lista las
propiedades para certificados propios, y [HTTPS y TLS](tls.md) los recorre paso a paso.

## Plugins de callback

Los callbacks de clase proceden de los plugins de callback indicados en
[`callbackPlugins`](configuration.md) (`MOCKSERVER_CALLBACK_PLUGINS`, `/libs:/extensions` en la imagen): móntelos en
`/libs` o `/extensions`. La imagen estática carga plugins WASM (`.wasm`) y no puede cargar los nativos (`.so`,
`.dylib`, `.dll`). Cada plugin se nombra en stderr al cargarse; el que falla se informa y se omite
([plugins de callback](../../../callback-plugins.md)).

## Clústeres

Toda imagen puede formar un clúster ([Configuración de clústeres](configuration.md)): los servidores que comparten el
nombre de clúster replican sus expectativas mediante los protocolos de red de JGroups e Infinispan.
`make container-tests` ejecuta contra la imagen los casos de clúster de Docker Compose y de Helm.

## Parada

`PUT /mockserver/stop` cierra los oyentes y deja que las peticiones en curso terminen durante un máximo de
[`stopDrainMillis`](configuration.md) (15 segundos por defecto). `SIGTERM`, que envía
`docker stop`, y `SIGINT` terminan el proceso con estado de salida 143 o 130, también como PID 1 de un contenedor. Si al
arrancar se define `persistExpectations`, `persistRecordedExpectations`, `persistRecordedRequestsToDisk` o
`recordOpenStreamsOnStop`, la señal detiene el servidor como `PUT /mockserver/stop`: espera hasta `stopDrainMillis` a las
peticiones en curso, termina de escribir los archivos y sale. Si no se define ninguna, el proceso termina de inmediato,
una vez escritas las líneas de consola ya encoladas, y no drena; para drenar entonces, envíe primero
`PUT /mockserver/stop`.

La espera necesita un periodo de gracia al menos igual a `stopDrainMillis`, o el entorno mata el proceso antes de que los
archivos estén completos. `docker stop` espera 10 segundos por defecto: auméntelo con `docker stop -t <segundos>` o con
`stop_grace_period` en un servicio de Docker Compose. En Kubernetes defina `terminationGracePeriodSeconds`
([`app.terminationGracePeriodSeconds`](kubernetes.md) en el chart de Helm, 45 segundos por defecto, suficiente para la
pausa previa a la parada y los 15 segundos de drenaje por defecto) por encima de la pausa previa más `stopDrainMillis`.

## Actualización

[Actualización](upgrading.md) tiene los pasos de cada versión.
