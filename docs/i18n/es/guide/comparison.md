# Comparación con MockServer

<!-- languages:begin -->
[English](../../../guide/comparison.md) · [Русский](../../ru/guide/comparison.md) · [中文](../../zh/guide/comparison.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/comparison.md: 1e49716da23d -->

mock-server es una reimplementación de MockServer 9.4.1 en Rust: la misma API REST, el mismo JSON de expectativas, la misma
línea de comandos y la misma configuración, contrastado con las respuestas de la propia imagen 9.4.1 de MockServer. Esta
página sirve para decidir si trasladar un conjunto de pruebas o un entorno: qué sigue igual, qué ganas y cuándo la imagen
de MockServer sigue siendo la mejor opción. [Migrar desde MockServer](migrating.md) explica cómo hacer el traslado.

## La respuesta corta

Pasa a mock-server cuando tus pruebas o entornos hablan con MockServer por la red, mediante la API REST, una biblioteca
cliente o un módulo de Testcontainers. Entonces cambiar la imagen es todo el cambio, y el servidor que obtienes es más
pequeño y más rápido.

Quédate con la imagen de MockServer mientras algo dependa de Java dentro del servidor: expectativas que nombran clases de
callback de Java, una `initializationClass`, extensiones cargadas desde jars, plantillas de respuesta en JavaScript, o un
servidor iniciado dentro de la propia JVM de la prueba, sin proceso aparte. [Lo que solo hace MockServer](#lo-que-solo-hace-mockserver)
indica qué necesita cada caso antes de poder trasladarse.

```mermaid
flowchart TD
    accTitle: Decidir si un conjunto de pruebas puede pasar a mock-server
    Q1{¿Tus expectativas nombran clases de Java o usan plantillas de JavaScript?}
    Q1 -->|sí| W[Escribe antes un plugin de callback o una plantilla Velocity o Mustache]
    Q1 -->|no| Q2{¿Se accede al servidor por la red?}
    Q2 -->|sí: API REST, un cliente, Testcontainers| M[Cambia la imagen]
    Q2 -->|no: en la JVM de la prueba| L[Usa el lanzador de Java, con el binario en la máquina]
    W --> Q2
```

## Lo que sigue igual

- **Todo lo que ve un cliente.** El plano de control bajo `/mockserver/`, el JSON de expectativas, verificaciones y
  registros recuperados, la línea de comandos, las variables de entorno `MOCKSERVER_*`, el archivo de propiedades y el
  directorio `/config` de la imagen son los de MockServer 9.4.1. Una biblioteca cliente o un módulo de Testcontainers
  hechos para 9.4.1 no necesitan cambios; tampoco los valores de un chart, salvo el nombre de la imagen
  ([Instalación](installation.md)).
- **Lo que puede simular.** HTTP/1.1, HTTP/2 y HTTP/3, TLS y TLS mutuo, gRPC, DNS, brokers AsyncAPI, reenvío y proxy,
  plantillas Velocity y Mustache, coincidencia con OpenAPI, importaciones, caos, clústeres y el panel
  ([Referencia de la API](api.md)).
- **Cómo se mantiene la igualdad.** Cada compilación reproduce escenarios grabados contra la imagen 9.4.1 de MockServer y
  compara las respuestas, y la CI ejecuta en cada push las pruebas del propio módulo de Testcontainers de MockServer
  contra esta imagen, en amd64 y arm64. Cada respuesta que aún difiere es una fila de
  [`docs/divergences.md`](../../../divergences.md), con su motivo; una diferencia que no figure en esa lista es un error
  que hay que reportar.

## Lo que ganas

**Velocidad y memoria.** La página [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) contiene la
ejecución de referencia: `bench/run.sh` en una máquina amd64, con ambas imágenes en Docker bajo los mismos límites de CPU
y memoria, tres rondas cada una, sobre todos los casos de la ejecución (peticiones con y sin coincidencia, cuerpos JSON,
cabeceras, `verify` y `retrieve`, con 1 o 1 000 expectativas, en los niveles de log `INFO` y `WARN`). En esa ejecución,
mock-server frente a la imagen de MockServer:

| Medida | mock-server |
| --- | --- |
| Peticiones por segundo | más en todos los casos: de [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) a [38×](https://oxidestack.github.io/mock-server/benchmarks/) |
| Tiempo de CPU por petición | menos en todos los casos: de [1.5×](https://oxidestack.github.io/mock-server/benchmarks/) a [39×](https://oxidestack.github.io/mock-server/benchmarks/) menos |
| Memoria máxima del contenedor | como mucho [149 MiB](https://oxidestack.github.io/mock-server/benchmarks/) en cualquier caso; la imagen de MockServer llega a entre [480 MiB](https://oxidestack.github.io/mock-server/benchmarks/) y [617 MiB](https://oxidestack.github.io/mock-server/benchmarks/) |
| Latencia p99 | menor en todos los casos ([la tabla](https://oxidestack.github.io/mock-server/benchmarks/)) |

La diferencia es menor en la petición más simple, un `GET` vacío, con o sin coincidencia, y mayor donde la coincidencia y
el registro de eventos trabajan más: cuerpos JSON, `verify` y `retrieve`. La compilación del sitio comprueba cada cifra de
la tabla con los resultados de la ejecución y falla cuando una ejecución nueva mueve alguna. Otra máquina u otra carga dan
otras cifras absolutas; lo que se mantiene es la comparación entre los dos servidores dentro de una misma ejecución. El
tiempo de arranque y arm64 no se midieron, así que no se afirma nada sobre ellos.

La memoria de mock-server crece con su registro de eventos, que acota `MOCKSERVER_MAX_LOG_ENTRIES`
([Operaciones](operations.md)).

**Sin JVM.** La imagen es un único ejecutable estático: nada que calentar, ningún heap que dimensionar, ningún
`JAVA_OPTS`. El mismo ejecutable corre fuera de un contenedor, descargado de una versión para Linux o macOS
([Instalación](installation.md)).

## Lo que solo hace MockServer

| Función de MockServer | Qué hace falta en mock-server |
| --- | --- |
| Clases de callback (`httpResponseClassCallback`, `httpForwardClassCallback`), una `initializationClass`, extensiones desde jars en `/libs` o `/extensions` | No hay classpath. Un callback o un inicializador es un [plugin de callback](../../../callback-plugins.md) nativo o WASM; hasta que lo escribas, el conjunto de pruebas sigue con la imagen de MockServer. |
| Plantillas de respuesta `JAVASCRIPT`, en la variante de imagen `graaljs` | No se incluye ningún motor de JavaScript (la imagen estándar de MockServer tampoco lo tiene). Reescribe esas plantillas en Velocity o Mustache ([Plantillas de respuesta](response-templates.md)). |
| `ClientAndServer`, que ejecuta el servidor dentro de la JVM de la prueba | El lanzador de Java conserva esa API pero ejecuta el binario como proceso aparte, que debe estar en la máquina ([Ejecutar el servidor](running.md)). Con Testcontainers no cambia nada. |
| Un jar para cualquier plataforma con JVM, Windows incluido, y un WAR para contenedores de servlets | Imágenes Linux para amd64 y arm64, y ejecutables para Linux y macOS. En otra plataforma, compila desde el código fuente o ejecuta la imagen. |
| Métricas de la JVM (series `jvm_*`) y opciones de la JVM | El endpoint de métricas ofrece en su lugar las series estándar `process_*` ([Actualización](upgrading.md)). |

Nada de esto está planificado. Si tu suite necesita algo de ello, como ganchos de extensión para plugins o
plantillas JavaScript, dilo en [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas), abre un [issue](https://github.com/oxidestack/mock-server/issues) o envía
un [pull request](https://github.com/oxidestack/mock-server/pulls): lo que piden los usuarios decide qué viene después.

**Trayectoria.** MockServer lleva una década en uso y tiene detrás muchas preguntas respondidas; el primer release candidate
de mock-server es de noviembre de 2026. Las filas abiertas de [`docs/divergences.md`](../../../divergences.md) son la medida
honesta de lo que aún difiere.

## ¿Y WireMock?

WireMock tiene su propia API y su propio formato de stubs, así que ninguno sustituye al otro directamente, y este proyecto no
lo ha medido. Un conjunto de pruebas que pase de WireMock a esta API puede llevarse sus stubs: `PUT /mockserver/import`
convierte los mappings de WireMock en expectativas ([Importar expectativas](importing-expectations.md)).

## En qué se apoya cada afirmación

Cada afirmación de esta página está demostrada, es decir, un comando que cualquiera puede ejecutar la reproduce y la
CI lo vuelve a ejecutar, o medida, es decir, una sola ejecución publicada que se cita solo junto con sus condiciones.
No se afirma nada más.

| Afirmación | Estado | Prueba |
| --- | --- | --- |
| Un cliente, un módulo de Testcontainers o un chart que maneja MockServer 9.4.1 maneja mock-server cambiando solo el nombre de la imagen | Demostrada, en cada push | Los escenarios grabados que reproduce cada compilación; las pruebas del propio módulo de Testcontainers de MockServer contra la imagen en amd64 y arm64; cada diferencia conocida es una fila de [`docs/divergences.md`](../../../divergences.md) |
| El inicio rápido del README funciona tal como está escrito | Demostrada, en cada push | La CI ejecuta sus comandos al pie de la letra contra la imagen recién compilada, en amd64 y arm64 |
| Un ejecutable estático, sin JVM, una imagen para amd64 y arm64 | Demostrada, en cada versión | El `Dockerfile` y el trabajo de la imagen |
| Cada versión está firmada y lleva SBOM y procedencia | Demostrada, en cada versión | [Verificar una imagen](installation.md#verificar-una-imagen) |
| Más peticiones por segundo, menos CPU, menos memoria y menor latencia p99 que la imagen de MockServer | Medida: una ejecución en una máquina amd64 | La página de [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) y `bench/run.sh` |
| Arranque más rápido, resultados en arm64, una comparación con WireMock | No medida | No se afirma nada |

## Mídelo tú mismo

La página [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) enumera la máquina de la ejecución, los digests de
las imágenes y los ajustes, cada cifra de cada caso con su rango entre rondas, y los resultados en bruto para descargar. Con
Docker y Python, `RESULTS=results.json bench/run.sh` ejecuta la misma carga contra ambas imágenes en tu propia máquina.
