# Rendimiento

<!-- languages:begin -->
[English](../../../guide/performance.md) · [Русский](../../ru/guide/performance.md) · [中文](../../zh/guide/performance.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/performance.md: f9316cb24a34 -->

Cuánto tráfico sirve un mock-server, qué cuesta en CPU y memoria, y qué cambiar cuando una instancia la comparten muchas
suites, soporta una prueba de carga o graba cuerpos grandes. Las cifras medidas están en la página de
[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/), con la máquina, la carga y la salida en bruto de la
ejecución; esta página las explica y enlaza.

| Página | Pregunta a la que responde |
| --- | --- |
| Rendimiento (esta página) | ¿Cuánto tráfico puede **servir** una instancia como mock y cómo se ajusta? |
| [Inyección de carga](load-injection.md) | ¿Cómo **envío** carga desde el servidor? |
| [Rendimiento de la inyección de carga](load-injection-performance.md) | ¿Cuánta carga puede **enviar** el servidor? |
| [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) | Las cifras medidas, con su ejecución |

Los ejemplos de esta página siguen una instancia compartida que simula un servicio de inventario para las suites de
pruebas de un equipo y para una prueba de carga nocturna contra `GET /inventory/42`.

## Leer las cifras

Para cada tipo de petición, la página de Benchmarks da las peticiones servidas por segundo, el tiempo de CPU por
petición, la latencia en p50, p99 y p99.9, y la memoria del proceso del servidor y de su contenedor. Cada tipo de
petición se mide con 1 y con 1000 expectativas, con nivel de registro `INFO` y `WARN`, y con el registro de eventos por
defecto y con `MOCKSERVER_MAX_LOG_ENTRIES=100000`:

| Fila | La petición | Qué representa |
| --- | --- | --- |
| `matched` | `GET /e<n-1>`, entre las expectativas `GET /e<i>` | la petición más barata que responde un mock |
| `unmatched` | una petición con la que no coincide ninguna expectativa | un `404`, con la búsqueda de la expectativa más cercana |
| `json` | un cuerpo JSON contra un matcher de cuerpo JSON | hacer coincidir lo que envía el código bajo prueba |
| `headers` | una petición que coincide por sus cabeceras | coincidencia de cabeceras |
| `verify` | `PUT /mockserver/verify` sobre un registro de eventos lleno | la verificación de una prueba |
| `retrieve` | `PUT /mockserver/retrieve` sobre un registro de eventos lleno | leer lo que se recibió |

[Comparación con MockServer](comparison.md) resume las cifras.

## Mantener la memoria acotada

El servidor guarda dos cosas que crecen con el uso: las **expectativas** y el **registro de eventos**, que guarda cada
petición recibida, la expectativa con la que coincidió y la respuesta enviada. El registro es lo que leen `verify`,
`retrieve` y el [panel](dashboard.md), por lo que el servidor lo mantiene en todos los niveles de registro.

Cada uno está acotado por un número. Cuando el registro se llena, se descartan las entradas más antiguas para hacer
sitio, y su memoria se libera de inmediato. Una petición añade dos o tres entradas (la petición, el resultado de la
coincidencia, la respuesta); en `INFO`, una petición comparada con muchas expectativas añade una entrada de coincidencia
o de no coincidencia por cada una.

```mermaid
flowchart TD
    accTitle: A dónde va la memoria del servidor y qué la acota
    R[GET /inventory/42] --> L[Registro de eventos: petición, coincidencia, respuesta]
    L --> B1{¿Más de maxLogEntries?}
    B1 -->|sí| D[Descartar las entradas más antiguas]
    E[PUT /mockserver/expectation] --> X[Expectativas]
    X --> B2{¿Más de maxExpectations?}
    B2 -->|sí| V[Descartar la expectativa más antigua]
```

Los valores por defecto de ambos números se deducen de la memoria que el servidor puede usar: el límite de memoria del
contenedor cuando lo tiene, si no la memoria de la máquina, o un tamaño de heap dado en `JAVA_TOOL_OPTIONS` (`-Xmx`)
cuando lo hay. Son como máximo 250 000 entradas de registro y 15 000 expectativas. Lea los valores que usa el servidor
en su configuración:

```bash
curl -s http://localhost:1080/mockserver/configuration | jq '{maxLogEntries, maxExpectations}'
```

```text
{
  "maxLogEntries": 250000,
  "maxExpectations": 15000
}
```

Una entrada de registro ocupa unos 4,6 KiB de memoria residente con peticiones típicas, más con cuerpos grandes.
Dimensione el registro según la memoria que dé al servidor: 100 000 entradas son unos 450 MiB, 40 000 unos 180 MiB. Para
el mock de inventario compartido en un contenedor de 512 MiB:

```sh
docker run -d -p 1080:1080 --memory 512m \
  -e MOCKSERVER_MAX_LOG_ENTRIES=40000 \
  -e MOCKSERVER_LOG_LEVEL=WARN \
  quay.io/oxidestack/mock-server:9.2.1
```

Qué más reduce la memoria:

- **Nivel de registro `WARN`.** Las entradas de coincidencia y no coincidencia por expectativa solo se guardan en `INFO`
  y en niveles más detallados. En `WARN` ni se crean ni se guardan, así que una petición contra muchas expectativas cuesta
  menos entradas y menos trabajo. Lo que lee `verify` se guarda en todos los niveles.
- **`maxLoggedBodyBytes`.** Guarda solo los primeros bytes de cada cuerpo registrado. Un `verify` que coincide por el
  cuerpo ve entonces el cuerpo acortado.
- **`maxExpectations` o `maxExpectationsSizeInBytes`.** Las expectativas con cuerpos grandes ocupan memoria en
  proporción a ellos; la segunda las acota por tamaño en lugar de por número.

`maxEventLogSizeInBytes` no acota la memoria, ni tampoco `disableLogging` y `disableSystemOut`: silencian la consola, y
las peticiones se siguen registrando.

### Vigilarla

Con `metricsEnabled=true`, `GET /mockserver/metrics` informa, en formato Prometheus, de los tamaños del registro de
eventos y de las expectativas y de la memoria residente del proceso:

<!-- example-env: MOCKSERVER_METRICS_ENABLED=true -->

```bash
curl -s http://localhost:1080/mockserver/metrics | grep -E '^(mock_server_event_log_retained|mock_server_expectations_bytes|process_resident_memory_bytes)'
```

| Métrica | Qué mide |
| --- | --- |
| `mock_server_event_log_retained_entries` | entradas en el registro de eventos |
| `mock_server_event_log_retained_bytes` | los bytes que ocupan |
| `mock_server_expectations_bytes` | los bytes que ocupan las expectativas |
| `process_resident_memory_bytes` | la memoria residente del proceso |

`docker stats` muestra la memoria del contenedor frente a su límite. Un contenedor terminado por memoria
(`"OOMKilled": true`, código de salida 137) necesita un `maxLogEntries` menor o un límite mayor.
[Observabilidad](observability.md) tiene todas las métricas.

### Cuerpos grandes por proxy

Un servidor que hace de proxy y graba cuerpos grandes, como completions de LLM o descargas de archivos, guarda cada
cuerpo en sus entradas de registro. Acótelos con `maxLoggedBodyBytes` y con un `maxLogEntries` dimensionado según la
memoria, como arriba.

## Cuando el servidor se vuelve lento o fallan las conexiones

Empiece por lo que ve:

```mermaid
flowchart TD
    accTitle: Encontrar qué límite ha alcanzado un servidor lento o que falla
    S{¿Qué ve?} -->|Too many open files| F[Descriptores de archivo de esa máquina]
    S -->|Can't assign requested address| P[Puertos efímeros de la máquina cliente]
    S -->|latencia mediana de 1 s, sin errores| Q[Cola de aceptación llena durante una ráfaga de conexiones]
    S -->|cada vez más lento, la memoria sube| M[Registro de eventos o expectativas demasiado grandes]
```

Los tres primeros son límites del sistema operativo, en la máquina que ejecuta el servidor o en la que envía la carga,
la que llegue antes a su límite. Ningún ajuste del servidor los cambia. El último es del propio servidor:
[Mantener la memoria acotada](#mantener-la-memoria-acotada).

### Too many open files

Cada conexión TCP abierta ocupa un descriptor de archivo, así que el límite de archivos abiertos del proceso acota las
conexiones que mantiene. El servidor se ejecuta con el límite con el que se inicia y no lo cambia. Súbalo donde se inicia
el servidor:

- en una unidad de systemd: `LimitNOFILE=1048576`;
- para un contenedor: `docker run --ulimit nofile=1048576:1048576`; en Kubernetes el valor por defecto del runtime ya
  suele ser alto;
- en macOS, en el shell que inicia el binario: `ulimit -n 65536`.

El error procede de la máquina que lo informa, no de que el servidor rechace una conexión ni de la red.

### Can't assign requested address

Una conexión se identifica por dirección de origen, puerto de origen, dirección de destino y puerto de destino. Un
generador de carga que abre muchas conexiones a un servidor toma para cada una un puerto de origen de su rango efímero,
así que ese rango limita cuántas mantiene a la vez:

| Plataforma | Rango por defecto | Conexiones a la vez | Para ampliarlo |
| --- | --- | --- | --- |
| macOS | 49152–65535 | unas 16 000 | `sudo sysctl -w net.inet.ip.portrange.first=32768` |
| Linux | 32768–60999 | unas 28 000 | `sysctl -w net.ipv4.ip_local_port_range="10000 65535"`, o `docker run --sysctl net.ipv4.ip_local_port_range="10000 65535"` |

- **Mantenga el inicio del rango bien por encima de los puertos de los servicios fijos.** Una conexión que toma un puerto
  que un servicio enlaza más tarde impide que ese servicio lo enlace. 32768, el inicio por defecto de Linux, es un suelo
  seguro.
- **`sysctl -w` dura hasta el siguiente reinicio.** Hágalo permanente en `/etc/sysctl.conf` en macOS o en un archivo
  bajo `/etc/sysctl.d/` en Linux; `docker run --sysctl` solo se aplica a ese contenedor.
- **Las conexiones cerradas retienen su puerto un tiempo** en `TIME_WAIT`: 30 segundos en macOS (el doble de
  `net.inet.tcp.msl`, 15 segundos), 60 segundos en Linux. Una prueba que cierra 10 000 conexiones y abre otras 10 000
  necesita 20 000 puertos. En Linux, `net.ipv4.tcp_tw_reuse=1` reutiliza esos sockets para nuevas conexiones salientes
  (su valor por defecto, `2`, lo hace solo para loopback). macOS no tiene un ajuste así: espere entre ejecuciones.
- **Más puertos en el servidor no ayudan**: el rango es del cliente. Para ir más allá, añada direcciones de origen del
  cliente (alias de loopback) o más máquinas que envíen carga.

La solución de este error no es la de *Too many open files*: aplique la que nombra el mensaje.

### Cerca de un segundo de latencia, sin errores

Mientras el servidor acepta conexiones, el kernel guarda los handshakes completados en una cola hasta que el servidor los
toma. El servidor escucha con una cola de 1024. El kernel la acota con `net.core.somaxconn` en Linux y
`kern.ipc.somaxconn` en macOS; un contenedor tiene la suya (`docker run --sysctl net.core.somaxconn=16384`). Cuando la
cola está llena, el kernel descarta el handshake y el cliente lo reenvía tras su primer tiempo de espera, cerca de un
segundo en Linux. Así, una ráfaga de conexiones nuevas se ve como una latencia mediana de cerca de un segundo y sin
errores. Las peticiones sobre conexiones ya abiertas nunca esperan en esta cola: mantenga vivas las conexiones en el
generador de carga.

### Cada vez más lento bajo carga sostenida

Un registro de eventos lleno cuesta memoria, no pausas: cada entrada descartada se libera de inmediato. Lo que crece con
el número de expectativas es el trabajo de coincidencia que hace una petición: a partir de 64 expectativas, el servidor
las indexa por ruta literal (más abajo). Mire las métricas de memoria de arriba y luego use estas:

| Cambio | Cuándo | Qué cuesta |
| --- | --- | --- |
| reducir `maxLogEntries` | la memoria crece más allá de la que tiene el servidor | menos historial para `verify`, `retrieve` y el panel |
| nivel de registro `WARN` | muchas expectativas, tasas de peticiones altas | sin entradas de coincidencia por expectativa en el registro |
| definir `maxLoggedBodyBytes` | cuerpos de petición o respuesta grandes | un `verify` sobre el cuerpo lo ve acortado |
| reducir `maxExpectations` | las expectativas guardan cuerpos grandes | menos expectativas a la vez |
| subir la memoria del contenedor | los valores por defecto que da dejan demasiado poco | más memoria |

La página de Benchmarks mide el servidor con su registro por defecto y con `maxLogEntries=100000`, lo que muestra qué
cuesta el tamaño del registro.

### Ajustes según el uso

| Uso | Ajustes |
| --- | --- |
| el mock de una suite de pruebas | los valores por defecto; el límite de memoria del contenedor dimensiona el registro |
| una instancia compartida de larga duración | `maxLogEntries` dimensionado según su memoria, `WARN` |
| una prueba de carga, o tasas de peticiones altas | `WARN`, un `maxLogEntries` pequeño, `maxLoggedBodyBytes` con cuerpos grandes |

## Ejecutar más de un nodo

Un nodo sirve una tasa alta de peticiones. Para alta disponibilidad, actualizaciones progresivas o más capacidad,
ejecute varios nodos que compartan su estado. [Despliegue centralizado](centralised-deployment.md) tiene las
arquitecturas, con ejemplos de Docker Compose y Helm.

### Estado replicado

El backend de estado en clúster replica el estado entre los nodos mediante JGroups, de forma síncrona: las expectativas,
el estado de los escenarios, los almacenes de datos CRUD y los perfiles de caos están en cada nodo en cuanto vuelve una
escritura, y el límite `times` de una expectativa cuenta en todo el clúster. No hace falta un sistema de archivos
compartido, y todas las imágenes del servidor lo tienen. Actívelo con:

| Propiedad | Variable de entorno | Valor por defecto | Establecer a |
| --- | --- | --- | --- |
| `stateBackend` | `MOCKSERVER_STATE_BACKEND` | `memory` | `infinispan` |
| `clusterEnabled` | `MOCKSERVER_CLUSTER_ENABLED` | `false` | `true` |
| `clusterName` | `MOCKSERVER_CLUSTER_NAME` | `mockserver-cluster` | un nombre, el mismo en cada nodo |

El registro de eventos permanece en el nodo que recibió cada petición, así que `verify` y `retrieve` ven solo las
peticiones de ese nodo. Para contar en todo el clúster, defina `clusterVerifyFanIn=true` y liste los demás nodos en
`clusterVerifyFanInPeers` (`http://mockserver-1:1080,http://mockserver-2:1080`): cada nodo pregunta entonces a sus pares
por las peticiones que registraron. Esto se aplica a las verificaciones por recuento (`exactly`, `atLeast`, `atMost`);
una verificación de una secuencia y el tráfico en vivo del panel permanecen en un nodo. Cuando el plano de control exige
credenciales, defina `clusterFanInPeerAuthToken`, el mismo en cada nodo, con lo que un nodo envía a sus pares
(`Bearer <jwt>`); sin él, los pares rechazan la consulta y la verificación falla.

### Un archivo compartido en su lugar

Varios nodos independientes pueden compartir expectativas mediante un archivo de lectura y escritura. Un nodo escribe el
archivo cuando cambian sus expectativas y lo lee cuando el archivo cambia, así que los demás ven un cambio un momento
después, no al instante. Esto sirve para unos pocos nodos que ya comparten un volumen. Cada nodo necesita:

- el mismo sistema de archivos, de lectura y escritura: la misma máquina, NFS, AWS EFS, Azure Files;
- los mismos ajustes de [inicialización](initializing-expectations.md) y de
  [persistencia](../../../guide/persisting-expectations.md), ambos sobre el mismo archivo;
- un puerto propio, cuando comparten máquina.

Inicie cada nodo así (inicia un servidor, así que la comprobación de ejemplos no lo ejecuta):

```bash nocheck
MOCKSERVER_INITIALIZATION_JSON_PATH=inventory-expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=inventory-expectations.json \
mock-server run -p 1080
```

## Cómo se miden las cifras

Las produce el `bench/run.sh` del repositorio ([`bench/README.md`](../../../../bench/README.md) dice cómo ejecutarlo):

- **Cada servidor con los mismos límites.** Este servidor y la imagen de comparación que fija `oracle.env` se ejecutan
  en Docker, cada uno con 2 CPU y 1 GiB de memoria, en un mismo host, alternando su orden entre rondas.
- **Carga de [oha](https://github.com/hatoo/oha)** sobre 64 conexiones.
- **Un calentamiento antes de cada ventana**, de 20 segundos por defecto, y luego tres rondas de una ventana medida.
- **Tiempo de CPU por petición, no solo peticiones por segundo.** El tiempo de CPU del contenedor durante la ventana,
  dividido por las peticiones que sirvió, se mantiene en una máquina compartida; la tasa de peticiones depende de qué
  más ejecute la máquina.
- **Se conserva todo.** La hora de la ejecución, el commit, los digests de las imágenes, la máquina, la carga media y
  cada lectura en bruto se publican con la página de Benchmarks (`results-raw.tar.gz`).

Cada cambio también se controla en CI según las instrucciones y las asignaciones que toma una petición, frente a una
línea base confirmada (`bench/gate.py`). Las ejecuciones anteriores, cada una con su propio método, se registran en
[`docs/benchmarks.md`](../../../benchmarks.md); compárelas entre sí, no con la página de Benchmarks.

## Cómo maneja el servidor una petición

De dónde salen las cifras:

- **Un runtime asíncrono.** [Tokio](https://tokio.rs) y [hyper](https://hyper.rs) sirven cada conexión desde un pool de
  hilos de trabajo, uno por CPU salvo que `nioEventLoopThreadCount` fije el número, sin un hilo por petición.
- **Un índice de expectativas.** A partir de 64 expectativas, las que tienen una ruta literal se indexan por ella, y una
  petición se compara solo con aquellas cuya ruta puede coincidir con ella y con las que no se pueden indexar (una ruta
  con regex). Se siguen comparando en orden de coincidencia, así que la respuesta es la que da un recorrido completo.
- **Una instantánea contra la que comparar.** Una petición se compara con una instantánea de las expectativas, sin
  bloqueo, y añadir o quitar una expectativa no espera a las peticiones en curso.
- **Matchers que se detienen pronto.** La comparación con una expectativa se detiene en su primer campo que no
  coincide.
- **Conexiones upstream en pool.** Las peticiones reenviadas y por proxy reutilizan conexiones con el servidor upstream.
- **Temporizadores para los retrasos.** Un retraso de respuesta es un temporizador, que no retiene ningún hilo.
- **El registro de eventos se escribe en el sitio**, a medida que se maneja cada petición, y se libera entrada a entrada.
- **[mimalloc](https://github.com/microsoft/mimalloc)** como asignador de la compilación estática de la imagen.

## Referencia

Los ajustes que afectan al rendimiento y a la memoria. [Configuración](configuration.md) tiene cada propiedad y su
variable de entorno.

| Propiedad | Valor por defecto | Efecto |
| --- | --- | --- |
| `nioEventLoopThreadCount` | uno por CPU | el número de hilos de trabajo |
| `maxExpectations` | según la memoria, como máximo 15 000 | las expectativas guardadas |
| `maxExpectationsSizeInBytes` | `0`, sin límite | un límite a los bytes que ocupan las expectativas |
| `maxLogEntries` | según la memoria, como máximo 250 000 | las entradas del registro de eventos guardadas |
| `maxLoggedBodyBytes` | `0`, cuerpos completos | los bytes que se guardan de cada cuerpo registrado |
| `logLevel` | `INFO` | en `WARN`, sin entradas de coincidencia por expectativa |
| `maxInboundConnections` | `0`, sin límite | las conexiones servidas a la vez |
| `soBacklog` | `1024` | la profundidad de la cola de aceptación, leída al inicio |
| `actionHandlerThreadCount`, `clientNioEventLoopThreadCount`, `webSocketClientEventLoopThreadCount` | — | sin efecto; el servidor avisa al iniciar cuando se define uno |
