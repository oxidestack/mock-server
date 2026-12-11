# Tiempo de arranque

<!-- languages:begin -->
[English](../../../guide/startup-time.md) · [Русский](../../ru/guide/startup-time.md) · [中文](../../zh/guide/startup-time.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/startup-time.md: 0597de4c2604 -->

Cuánto tarda mock-server en estar listo, qué hace antes de responder y cómo medirlo en tu propia máquina. Para una suite
de pruebas, importa más con qué frecuencia lo arrancas que cuánto dura un arranque: [Pruebas rápidas](../../../guide/fast-tests.md)
muestra cómo arrancarlo una vez por suite.

```mermaid
sequenceDiagram
    accTitle: Qué hace mock-server entre su arranque y su primera respuesta
    participant D as docker run
    participant M as mock-server
    participant W as Tu estrategia de espera
    D->>M: arrancar el binario
    M->>M: leer la configuración, enlazar el puerto 1080
    M->>M: PUT /mockserver/status a sí mismo
    M-->>D: línea de registro "started on port: 1080"
    W->>M: PUT /mockserver/status
    M-->>W: 200 OK
```

## Qué arranca

La imagen `quay.io/oxidestack/mock-server:9.2.1` contiene un único binario enlazado estáticamente, `/mock-server`, sobre
una base vacía (`scratch`), para `linux/amd64` y `linux/arm64` bajo la misma etiqueta. El binario es el punto de entrada:
no arranca antes ningún entorno de ejecución, al arrancar no se carga ni se compila nada, y hay una sola imagen, sin
variante ajustada al tiempo de arranque. La comprobación de salud de la imagen ejecuta `mock-server healthcheck` cada
5 segundos.

Desde pruebas Java, el [lanzador Java](../../../java-launcher.md) arranca el mismo binario como proceso hijo de la JVM de
la prueba, de modo que no se crea ningún contenedor ([Ejecutar el servidor](running.md)).

## Qué hace el servidor antes de estar listo

En orden:

1. Lee su configuración: opciones de línea de comandos, propiedades del sistema, variables de entorno y el archivo de
   propiedades.
2. Enlaza sus puertos.
3. Se envía a sí mismo una petición, `PUT /mockserver/status`, por HTTP simple a `127.0.0.1` en su primer puerto, con
   tiempos de espera de conexión y lectura de 2 segundos, y espera la respuesta.
4. Registra `started on port: 1080` (con su propio puerto) y acepta peticiones.

Como el servidor espera su propia petición antes de informar de que ha arrancado, esa petición siempre se ha procesado
antes de la primera tuya. Si falla (un tiempo de espera, una conexión rechazada), el servidor continúa y registra el
fallo solo con el nivel de registro `TRACE`. `status` responde sin credenciales, así que la petición funciona cuando la
[autenticación del plano de control](control-plane-auth.md) está activada.

Para arrancar sin ella, de modo que el servidor no haya procesado ninguna petición cuando informa de que ha arrancado,
pon `startupWarmup` a `false`:

```sh
mock-server run -p 1080 -Dmockserver.startupWarmup=false
```

o, en un contenedor, la variable de entorno `MOCKSERVER_STARTUP_WARMUP=false`. [Configuración](configuration.md) tiene
las otras formas de establecer una propiedad.

### TLS se prepara en el primer uso

La autoridad certificadora se carga, y el certificado del propio servidor se genera, la primera vez que una conexión
necesita TLS, que suele ser la primera petición HTTPS. Un servidor que solo ve HTTP simple no hace ninguna de las dos
cosas. Para tener ambas listas al arrancar, por ejemplo porque se mide la primera petición HTTPS, pon
`proactivelyInitialiseTLS=true` (`MOCKSERVER_PROACTIVELY_INITIALISE_TLS=true`).

Las peticiones reenviadas y las que pasan por el proxy se ejecutan en los mismos hilos que todas las demás, así que la
primera tampoco arranca nada.

## Esperar hasta que esté listo

Una prueba debe esperar a que `PUT /mockserver/status` responda `200`, no un tiempo fijo. Los módulos de Testcontainers
lo hacen por defecto ([Testcontainers](testcontainers.md)). Una estrategia de espera que aguarda la comprobación de salud
del contenedor espera, en cambio, al siguiente intervalo de 5 segundos de esa comprobación, que es más largo.

En un script de shell, sondea el endpoint:

```bash
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.05; done
```

## Medirlo en tu máquina

La cifra que ve una prueba es el tiempo desde `docker run` hasta el primer `200` de `PUT /mockserver/status`. Este script
lo mide una vez (arranca Docker, así que la comprobación de ejemplos de la página no lo ejecuta, y `date +%s%N` necesita
`date` de GNU):

```bash nocheck
start=$(date +%s%N)
docker run -d --rm --name startup-probe -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1 > /dev/null
until curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/status; do sleep 0.002; done
echo "ready after $(( ($(date +%s%N) - start) / 1000000 )) ms"
docker rm -f startup-probe > /dev/null
```

Para cifras comparables, `bench/startup.sh <image> [runs]` del repositorio arranca la imagen 11 veces (por defecto) con
`--cpus 2` y lee las marcas de tiempo del propio Docker. Imprime tres columnas por ejecución: del arranque del contenedor
a la línea de registro `started on port`, de la creación del contenedor a su arranque, y de `docker run` a la línea de
registro ([`bench/README.md`](../../../../bench/README.md)).

Al leer los números:

- **Toma la mediana** de varios arranques. El primer arranque tras descargar una imagen suele ser más lento, mientras la
  caché de páginas está fría.
- **Compara solo en una misma máquina.** Las cifras dependen del host, del demonio de Docker y de su controlador de
  almacenamiento.
- **La mayor parte del tiempo es de Docker.** Crear el contenedor, su red y su mapeo de puertos lleva más tiempo que el
  arranque del propio servidor. Arrancar el binario directamente, `mock-server run -p 1080`, mide solo el servidor.

La página [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) del proyecto informa de rendimiento,
latencia, CPU y memoria; no informa del tiempo de arranque.

## Referencia

| Propiedad | Variable de entorno | Por defecto | Efecto |
| --- | --- | --- | --- |
| `startupWarmup` | `MOCKSERVER_STARTUP_WARMUP` | `true` | enviar `PUT /mockserver/status` al primer puerto del servidor antes de informar de que ha arrancado |
| `proactivelyInitialiseTLS` | `MOCKSERVER_PROACTIVELY_INITIALISE_TLS` | `false` | cargar la autoridad certificadora y generar el certificado del servidor al arrancar, no en la primera conexión TLS |

## Adónde ir después

| Para | Lee |
| --- | --- |
| arrancar el servidor una vez por suite y reiniciarlo entre pruebas | [Pruebas rápidas](../../../guide/fast-tests.md) |
| ver el rendimiento y la latencia una vez en marcha | [Rendimiento](performance.md) |
| elegir entre la imagen, el binario, Helm y el lanzador Java | [Ejecutar el servidor](running.md) |
| ejecutar una clase Java como callback sin una JVM en el servidor | [Plugins de callback](../../../callback-plugins.md), [Extensiones](../../../guide/extensions.md) |
