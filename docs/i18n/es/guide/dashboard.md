# Panel

<!-- languages:begin -->
[English](../../../guide/dashboard.md) · [Русский](../../ru/guide/dashboard.md) · [中文](../../zh/guide/dashboard.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/dashboard.md: 7c6f890905de -->

El panel es una página web que el servidor sirve en `/mockserver/dashboard`. Muestra, a medida que ocurren, las
expectativas que tiene el servidor, las peticiones que recibe, qué respondió y por qué, y te permite hacer casi todo lo
que hace la API REST con un formulario en lugar de un comando `curl`: crear un mock, verificar una petición, inyectar
un fallo, lanzar una prueba de carga. Ábrelo junto a una ejecución de pruebas cuando quieras ver qué envía tu código, o
cuando una petición no obtiene la respuesta que esperabas.

```mermaid
sequenceDiagram
    accTitle: Cómo obtiene sus datos el panel
    accDescr: El navegador carga la página, abre un WebSocket por el que el servidor envía las listas en vivo, y envía sus cambios mediante la API REST.
    participant B as Navegador
    participant M as mock-server
    B->>M: GET /mockserver/dashboard
    M-->>B: la página
    B->>M: abrir el WebSocket /_mockserver_ui_websocket
    M-->>B: mensajes de log, expectativas, peticiones recibidas y reenviadas
    B->>M: un filtro de peticiones, como trama de texto
    M-->>B: las mismas listas, filtradas
    M-->>B: una trama nueva tras cada cambio, como máximo una por segundo
    B->>M: PUT /mockserver/expectation, /clear, /verify ...
```

Los ejemplos de esta página simulan el servicio de inventario de [Primeros pasos](getting-started.md):
`GET /inventory/42` responde con el nivel de existencias del artículo 42.

## Abrir el panel

Todas las imágenes del servidor incluyen el panel. Inicia una y abre `http://localhost:1080/mockserver/dashboard` en un
navegador:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.1
```

El comando `ui` inicia el servidor y abre el panel en el navegador predeterminado del escritorio; también imprime la
dirección, para una máquina sin escritorio:

```sh
mock-server ui -p 1080
```

```text
Dashboard UI: http://localhost:1080/mockserver/dashboard
```

Un binario que compilas tú mismo incluye el panel solo si sus archivos estaban presentes en la compilación:
`cargo build` los construye cuando Node 22 está en el PATH (o con `make dashboard` una vez), y la compilación los
incorpora. Un binario compilado sin ellos sirve todo lo demás, y `/mockserver/dashboard` responde `404 Not Found`
([Instalación](installation.md)).

Desde el código de pruebas Java, `MockServerClient.openUI()` abre el panel del servidor con el que habla el cliente y
espera un segundo para que la página esté escuchando antes de que la prueba continúe; `openUI(TimeUnit, long)` fija esa
espera. El `ClientAndServer` del [lanzador Java](../../../java-launcher.md) hace lo mismo, y lo abre al arrancar si el
nivel de log es `DEBUG` y `launchUIForLogLevelDebug` está activado.

### En un nombre de host distinto de localhost

El panel llama a la API REST del servidor desde el navegador, y el servidor responde a esas llamadas solo desde una
página en la que pueda confiar, para que un sitio web no pueda alcanzarlo mediante DNS rebinding. Sin ningún ajuste, el
panel funciona cuando lo abres en `localhost`, una dirección IP, un nombre sin puntos (un servicio de Docker Compose
como `mock-server`) o un nombre que termina en `.svc`, `.svc.cluster.local` o `.internal`. En cualquier otro nombre sus
llamadas reciben `403 Forbidden` y la página no puede cargar sus datos.

```mermaid
flowchart TD
    accTitle: Si el servidor responde al panel en un nombre de host dado
    O[El panel llama a la API REST] --> L{¿Abierto en localhost, una IP, un nombre sin puntos o bajo .svc o .internal?}
    L -->|sí| A[Respondido]
    L -->|no| T{¿Nombre bajo controlPlaneTrustedHostSuffixes?}
    T -->|sí| A
    T -->|no| C{¿Origen listado en controlPlaneCorsAllowOrigin?}
    C -->|sí| A
    C -->|no| F[403 Forbidden]
```

Para el servidor compartido de un equipo en `mocks.corp.example`, añade el sufijo privado con el que termina el nombre:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_TRUSTED_HOST_SUFFIXES=corp.example \
  quay.io/oxidestack/mock-server:9.4.1
```

Un sufijo público (`com`, `co.uk`) se rechaza con un aviso al arrancar: cualquiera puede registrar un nombre bajo él.
También funciona listar el origen completo de la página en `controlPlaneCorsAllowOrigin`
(`http://mocks.corp.example:1080`) ([CORS](cors.md)). Cuando el plano de control pide credenciales, el panel y su
WebSocket necesitan las mismas ([Autorización del plano de control](control-plane-auth.md)).

## Orientarse

La barra superior es la misma en todas las vistas. De izquierda a derecha:

- El nombre del producto, un enlace a [Primeros pasos](#primeros-pasos) y seis menús que agrupan las vistas según lo
  que estés haciendo: **Simular**, **Observar**, **Verificar**, **Resiliencia**, **IA** e **Inspeccionar**. En una
  ventana estrecha se pliegan en un único menú **Todas las vistas**. La línea bajo la barra dice qué hace la vista
  actual. El panel se reabre en la última vista que usaste, y cada vista tiene una dirección propia, como
  `/mockserver/dashboard#/traffic`, para guardarla o compartirla.
- Los controles: el modo de funcionamiento, la conexión, el menú de borrado, la configuración, el menú
  **Herramientas**, un espacio de trabajo nuevo, el tema, los atajos y el idioma. [Las vistas](#las-vistas) los
  enumera.

### Idioma y tema

El panel habla inglés, ruso, chino (simplificado) y español. Arranca en el idioma de `?lang=` en la dirección de la
página (`/mockserver/dashboard?lang=ru`); si no, en el que elegiste antes; si no, en el primero de los cuatro que
prefiere tu navegador; si no, en inglés. El selector de idioma de la barra, y el del cuadro de atajos, lista cada
idioma con su propio nombre y cambia al instante sin recargar. Una elección hecha en el selector, y un `?lang=` válido,
se recuerdan en el navegador para la próxima visita.

El tema sigue el esquema claro u oscuro del sistema. El menú de tema (el icono del sol) fija **Oscuro** o **Claro** en
su lugar, o vuelve a **Según el sistema**; el navegador recuerda la elección y la aplica en todas las pestañas de ese
navegador.

## Seguir una ejecución de pruebas

La **Vista en vivo**, bajo **Observar**, muestra cuatro paneles que se llenan a medida que tu código habla con el
servidor. Crea la expectativa para el artículo 42 y envía una petición que responde y otra que no:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

```bash status=200,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/7
```

En menos de un segundo los paneles muestran:

| Panel | Qué muestra ahora |
| --- | --- |
| **Mensajes del registro** | la expectativa que se crea; para el artículo 42, la petición, la coincidencia y la respuesta; para el artículo 7, la petición, por qué no coincidió la expectativa y el `404` |
| **Expectativas activas** | la expectativa de `GET /inventory/42` |
| **Solicitudes recibidas** | ambas peticiones, cada una con su estado |
| **Peticiones reenviadas** | nada: no se reenvió ninguna petición |

Cada panel es una lista de filas de una línea con un contador encima. Haz clic en una fila para abrirla bajo la lista:
la petición, respuesta o expectativa completa como árbol JSON, con un botón **Copiar**. Haz clic de nuevo en la fila, o
en el botón de cerrar, para cerrarla. El log y los paneles de peticiones listan primero la entrada más antigua y añaden
las nuevas al final; las expectativas conservan el orden en que las prueba el servidor. Arrastra las barras entre los
paneles, o enfoca una y usa las teclas de flecha, para cambiar su tamaño; el navegador recuerda los tamaños. Una
ventana estrecha muestra una sola columna.

![La vista Live con cuatro paneles (mensajes del registro, expectativas activas, peticiones recibidas y peticiones reenviadas por proxy) tras las dos peticiones de ejemplo](../../../../site/src/assets/dashboard/es/dashboard.png)

Mientras no hay datos, un panel dice cómo conseguirlos: el panel de Solicitudes recibidas muestra un comando `curl -x`
que envía una petición a través del servidor como proxy, y **Copiar el ejemplo** lo copia.

### Mensajes del registro

El log agrupa bajo un mismo id de correlación las entradas que causó una petición (recibida, con coincidencia o sin
ella, respondida). Una fila muestra el tipo de la primera entrada, el número de entradas y la ruta; ábrela para ver
cada entrada con su hora y su propio punto de color. Los chips **Relacionadas** de una entrada saltan a las demás de su
grupo. Los tipos:

| Tipo | Se escribe cuando |
| --- | --- |
| `RECEIVED_REQUEST` | llega una petición |
| `EXPECTATION_MATCHED` | una expectativa coincide con ella |
| `EXPECTATION_NOT_MATCHED` | una expectativa no coincide con ella, con una sección **Por qué** que lista los campos |
| `EXPECTATION_RESPONSE` | el servidor responde a partir de una expectativa con coincidencia |
| `NO_MATCH_RESPONSE` | nada coincidió y el servidor respondió `404` |
| `FORWARDED_REQUEST` | se reenvió una petición, con la respuesta que volvió |
| `CREATED_EXPECTATION`, `REMOVED_EXPECTATION` | se añade una expectativa, o se elimina o se agota |
| `VERIFICATION`, `VERIFICATION_FAILED` | se ejecutó una verificación, o falló |
| `INFO`, `WARN`, `ERROR` | cualquier otra cosa que registra el servidor |

Un grupo abierto tiene botones para lo que quizá quieras hacer después: los ocho primeros caracteres del id de
correlación (haz clic para copiarlo), **Explicar**, **Verificar esta solicitud**, **Crear a partir de esto**, **¿Por
qué no coincidió?** y **Generar un stub** en una petición sin coincidencia, y **Copiar**. **Crear a partir de esto**
abre un menú que lleva la petición a otra vista: **Un mock**, **Un punto de interrupción para este método y ruta**,
**Una verificación de esta petición**, y caos para el host de la petición. Un elemento que la petición no puede
alimentar aparece atenuado, con el motivo.

El servidor conserva las `maxLogEntries` entradas más recientes y descarta las más antiguas. Un aviso sobre los paneles
indica cuándo el log de eventos descartó eventos o expulsó entradas antiguas, por causa, con el ajuste que hay que
subir, y permanece cerrado hasta que el contador vuelve a crecer; lee las métricas del servidor, así que aparece solo
con `metricsEnabled` activado. Una verificación que falla porque se descartaron entradas que necesitaba lo dice en su
entrada `VERIFICATION_FAILED`, con el límite que hay que subir ([Configuración](configuration.md)).

### Expectativas activas

Las expectativas se listan en el orden en que las prueba el servidor: primero la de `priority` más alta, luego la más
antigua. Una fila muestra los ocho primeros caracteres del id, el método, la ruta y el tipo de acción, con chips para
un perfil de `chaos`, una `priority` distinta de cero y, en un mock de LLM, su proveedor, modelo, streaming, llamadas a
herramientas y turno. Abre una fila para **Editar**la o **Duplicar**la, ambas cosas en la vista Mocks; para
**Probar**la en el [probador de matchers](#menú-herramientas); para **Copiar**la; o para **Eliminar**la. Sobre la
lista, dos listas desplegables la acotan por tipo de acción y por proveedor de LLM, y **Seleccionar** activa casillas
para que **Eliminar N expectativas** quite varias a la vez, tras confirmar. El log y las peticiones grabadas se
conservan.

Mientras te desplazas por la lista o mantienes una fila abierta, esta permanece quieta: las expectativas que
desaparecieron se marcan como `removed`, y un chip, **N cambios retenidos: actualizar**, pone la lista al día cuando
haces clic en él.

**Revisar** abre un informe sobre las expectativas que nunca pueden coincidir, o que no coincidirán como se lee: una
que otra anterior siempre responde primero, una ruta sin `/` inicial, un `times` de `0`. Un hallazgo tiene una regla,
una gravedad, el mensaje, la expectativa relacionada y **Editar esta expectativa en Mocks**. Cuando Mocks o una
importación registra una expectativa en la que el servidor encuentra un problema, un chip **N avisos de revisión** abre
el mismo informe ([Diagnóstico de coincidencias](troubleshooting-matching.md)).

### Solicitudes recibidas

Toda petición que recibió el servidor, tanto si coincidió, se reenvió o recibió el `404`, con su estado. Una fila
muestra la hora, el método, la ruta y el estado, con un chip `GraphQL` y un chip `trace` (haz clic para copiar el
contexto de traza) donde corresponden. Las consultas DNS también se listan aquí, con el tipo de registro donde va el
método y el nombre donde va la ruta. Abre una fila para **¿Por qué no coincidió?** y **Generar un stub** (en un `404`),
**Capturar como mock**, **Verificar esta solicitud**, **Crear a partir de esto** y **Copiar**.

### Peticiones reenviadas

Cada petición que el servidor reenvió, tal como se envió, con la respuesta que dio el servicio real: el lugar donde
mirar cuando el servidor está delante de un servicio real ([Primeros pasos con el proxy](proxy.md)). Sus filas tienen
los mismos botones, menos los dos de las peticiones sin coincidencia.

## Averiguar por qué una petición no coincidió

La petición del artículo 7 de arriba recibió un `404`. El panel tiene cinco formas de averiguar por qué:

- **La sección Por qué.** En **Mensajes del registro**, abre la entrada `EXPECTATION_NOT_MATCHED`: lista los campos que
  coincidieron y los que no (aquí, la ruta).
- **Explicar.** El grupo de cada petición en el log tiene un botón **Explicar**: qué le pasó a la petición cuando
  llegó, qué expectativa la respondería ahora, cuáles se descartaron y por qué, y qué expectativas de menor prioridad
  oculta la ganadora. Indica si las expectativas cambiaron desde entonces.
- **¿Por qué no coincidió?**, en una fila de `404` o en un grupo del log: las expectativas comparadas con la petición,
  campo por campo, con la más cercana marcada y una pista. **Crear un mock a partir de esta petición** lleva la
  petición a Mocks.
- **Generar un stub**, en los mismos lugares: el servidor sugiere una o más expectativas que responderían a la
  petición, con su grado de confianza, y **Registrarlo** crea la que elijas.
- **Explicar solicitudes sin coincidencia**, una entrada de [Herramientas](#menú-herramientas): las últimas peticiones
  que ninguna expectativa respondió, cada una con las expectativas más cercanas y una corrección sugerida; **Aplicar la
  corrección** cambia la expectativa, y solo cuando haces clic en él. Si la expectativa se editó desde que se escribió
  la corrección, esta se rechaza.

En la vista Tráfico, los mismos cuadros están en una fila sin coincidencia, y un chip **N sin coincidencia** sobre la
lista abre la explicación de las recientes. El servidor registra el `404` de una petición sin coincidencia con nivel de
log `INFO` o inferior; con `WARN`, `ERROR` u `OFF` la vista Tráfico lo indica. [Diagnóstico de
coincidencias](troubleshooting-matching.md) tiene la API REST detrás de cada una.

## Mantener la vista legible

- **Filtro de peticiones.** El botón **Filtro de peticiones** sobre los paneles (o `Ctrl+Shift+F`, `⌘⇧F` en macOS)
  abre un formulario que acota la Vista en vivo, Tráfico y Traza a las peticiones con un método, una ruta o expresión
  regular de ruta, valores de cabecera, parámetro de consulta y cookie, un fragmento de cuerpo, HTTPS, keep-alive. El
  navegador envía el filtro al servidor, que devuelve solo las entradas que coinciden. **Filtro activado** lo activa y
  desactiva. **Guardar como ajuste** da nombre a un filtro para **Aplicar este ajuste** más tarde, en este navegador.
  En la Vista en vivo, **Mostrar los mensajes de las peticiones reenviadas** oculta del log las reenviadas.
- **Búsqueda.** Cada panel tiene un cuadro de búsqueda que conserva las filas que contienen las palabras que escribes,
  en cualquier parte. Escribe `/regex/` para una expresión regular, o términos como `status:404`, `method:POST`,
  `path:/inventory`, `host:` y `operation:`; Tráfico también acepta `kind:` y `model:`. Un término que el panel no
  puede usar se nombra y se ignora.
- **Seguir o pausar.** El chip **Siguiendo** de un panel en vivo lo mantiene desplazado a la entrada más reciente.
  Desplázate hacia arriba, o abre una fila, y pasa a **En pausa**, de modo que el panel permanece quieto mientras lees;
  vuelve al final, o haz clic en el chip, y vuelve a seguir. El botón de reproducir y pausar de la barra ajusta a la
  vez todos los paneles en vivo en pantalla, y solo aparece mientras hay alguno. Expectativas activas es una lista, no
  un flujo, y no tiene chip.
- **Borrar.** El icono de papelera de la barra abre un menú: **Borrar los registros** elimina el log y las peticiones
  grabadas y reenviadas y conserva las expectativas (`PUT /mockserver/clear?type=log`); **Borrar las expectativas**
  conserva los logs; **Restablecer el servidor** olvida todo el estado, como si acabara de arrancar. Cada una pregunta
  antes.

Los atajos de teclado (`?` los lista):

| Teclas | Acción |
| --- | --- |
| `Ctrl+K`, `⌘K` | abrir la Vista en vivo e ir al cuadro de búsqueda de los mensajes del registro |
| `Ctrl+Shift+L`, `⌘⇧L` | borrar los logs y las peticiones grabadas, tras confirmar; las expectativas se conservan |
| `Ctrl+Shift+F`, `⌘⇧F` | mostrar u ocultar el filtro de peticiones |
| `?` | listar los atajos |

Un atajo con `Ctrl` o `⌘` no hace nada mientras el foco está en un campo.

### Varias investigaciones o varios servidores

Un **espacio de trabajo** guarda una vista y los términos de búsqueda de sus paneles. **Nuevo espacio de trabajo**, el
botón más de la barra, añade uno, y aparece una fila de pestañas para cambiar entre ellos: haz doble clic en el nombre
de una pestaña para renombrarla, ciérrala para quitar el espacio. El navegador conserva los espacios, hasta veinte, y
los comparte entre sus pestañas. El tema y el idioma son los mismos en todos los espacios.

Un espacio puede hablar con otro servidor: el icono de servidor de su pestaña abre **Servidor de** ese espacio, que
pide un **Host**, un **Puerto**, **Usar HTTPS** y una **Ruta base** cuando un proxy sirve el servidor bajo una.
**Comprobar y usar** pide al servidor su estado antes de guardar; si no responde como lo hace un mock-server, el cuadro
dice por qué (se requieren credenciales, un certificado en el que el navegador no confía, un origen bloqueado, ninguna
respuesta en cinco segundos), y **Usarlo de todos modos** guarda el destino de todas formas, para un servidor que aún
no está en marcha. **Seguir la URL de la página** devuelve el espacio al servidor que sirvió la página. Todo lo que se
hace en ese espacio, la vista en vivo, un borrado, una limpieza, va solo a su servidor, y la pestaña muestra la
dirección del servidor. En una pestaña que no estás mirando y cuyo servidor no es el de la pantalla, un contador indica
cuántas peticiones, respuestas y tramas de flujo esperan en un punto de interrupción de ese servidor (una vez abierta su
vista Puntos de interrupción); al hacer clic se abre la vista Puntos de interrupción de ese espacio.

Un enlace también puede apuntar el panel a un servidor: los parámetros `host`, `port`, `secure` y `basePath` de la
dirección de la página fijan el destino. Cuando no es el servidor que sirvió la página, un aviso lo nombra y ofrece
**Usar el servidor de esta página**, ya que todo lo que hagas se envía allí. Un enlace que nombra un servidor se abre en él aunque el espacio actual tenga
servidor propio: se abre en un espacio que sigue el enlace, uno existente sin servidor propio o uno nuevo, y el espacio
actual conserva su servidor, su vista y sus búsquedas.

Al otro servidor se llega desde otro origen, así que el navegador le pregunta primero. Responde a un panel abierto en
`localhost`, `127.0.0.1` o `[::1]` sin ningún ajuste; un panel en cualquier otra dirección necesita su origen en el
`controlPlaneCorsAllowOrigin` del otro servidor. Las llamadas también fallan cuando ese ajuste lista otros orígenes y
no este, cuando un proxy delante del servidor elimina sus cabeceras CORS, y cuando el panel está en `https` y el
servidor en `http`. Un servidor que pide credenciales muestra **Se requiere autenticación**: un navegador no puede
añadir un token bearer a una conexión WebSocket, así que llega a un servidor así a través de un proxy que añada las
credenciales.

## Cómo funciona la vista en vivo

- **Una trama cada vez.** Tras un cambio en el log o en las expectativas, el servidor envía una trama nueva, como
  máximo una por segundo. Cuando el navegador aún no ha leído la última (una red lenta, cuerpos grandes), el servidor
  espera y luego envía el estado más reciente, en lugar de encolar tramas.
- **Las 100 más recientes.** Una trama lleva las 100 entradas más recientes de cada panel; el panel conserva lo que un
  panel en pausa ya mostraba. La vista Mocks lista todas las expectativas del servidor, e indica cuántas de cuántas
  lleva el flujo; su búsqueda pregunta al servidor.
- **Los cuerpos largos se recortan.** Un cuerpo que el flujo acortó se muestra con cuántos caracteres enseña de
  cuántos hay, y un botón **Cargar el cuerpo completo**; el servidor siempre conserva y sirve el cuerpo completo. Las
  acciones que envían, comparan o copian una petición o buscan una coincidencia con ella (Reenviar, Repetir, Copiar
  como curl, Capturar como mock, Comparar y otras) cargan primero el cuerpo completo. Una búsqueda mira solo la parte
  mostrada; Tráfico indica cuántos cuerpos están recortados, y **Buscar en los cuerpos completos** los carga. Editar
  una expectativa carga la entera desde el servidor, así que una edición nunca guarda un valor recortado. Cuando el log
  de eventos ya no conserva el resto, la nota lo dice y nombra los ajustes que hay que subir.
- **Una trama tiene un límite de tamaño.** Cuando las peticiones más recientes lo superarían, el panel muestra las más
  recientes que caben y dice que las más antiguas quedan fuera. Filtra las peticiones, o borra el log, para ver las
  más antiguas.
- **Reconexión.** El estado de la conexión es un chip en la barra: **Conectado**, **Conectando…**, **Desconectado**,
  **No se puede conectar** o **Se requiere autenticación**. Una conexión perdida se reintenta tras medio segundo y
  luego con el doble de intervalo cada vez, hasta cada 15 segundos. Tras 8 segundos caída, permanece un aviso, **Se
  perdió la conexión con …**, con **Reintentar ahora**, hasta que la conexión vuelve; las vistas muestran lo que
  tenían entretanto, que puede estar desactualizado.

## Las vistas

Los menús de navegación agrupan las vistas según lo que estés haciendo. Cada sección siguiente dice qué hace una vista
y dónde están la API REST, la propiedad de configuración o la página que hay detrás.

| Grupo | Vistas |
| --- | --- |
| Simular | [Primeros pasos](#primeros-pasos), [Mocks](#mocks), [Escenarios](#escenarios), [gRPC](#grpc), [Asíncrono](#asíncrono) |
| Observar | [Vista en vivo](#seguir-una-ejecución-de-pruebas), [Tráfico](#tráfico), [Traza](#traza), [Métricas](#métricas) |
| Verificar | [Verificar](#verificar), [Contrato](#contrato), [SLO](#slo), [Deriva](#deriva) |
| Resiliencia | [Caos](#caos), [Rendimiento](#rendimiento) |
| IA | [Optimización de LLM](#optimización-de-llm), [Estado de MCP](#estado-de-mcp), [Traza](#traza) |
| Inspeccionar | [Puntos de interrupción](#puntos-de-interrupción), [Auditoría](#auditoría), [Biblioteca](#biblioteca), [Clúster](#clúster) |

A la derecha de los menús, la barra contiene los controles. Un control que necesita algo que el servidor no tiene no se
muestra.

| Control | Qué hace | Más |
| --- | --- | --- |
| Modo de funcionamiento | una lista desplegable: `SIMULATE` responde solo a partir de expectativas, y una petición que nada cumple recibe `404`; `SPY` responde a partir de expectativas y reenvía toda otra petición a su host real; `CAPTURE` reenvía las peticiones sin coincidencia y graba cada intercambio como una expectativa | [Aislar un solo servicio](isolating-single-service.md) |
| `HTTP/3 · 2` | con HTTP/3 activado, un chip con las conexiones abiertas; pasa el cursor por encima para ver el puerto UDP | [HTTP/3](http3.md) |
| Seguir o pausar | ajusta todos los paneles en vivo en pantalla a seguir o pausar | |
| Conexión | el estado de la conexión en vivo; pasa el cursor por encima para ver la dirección | |
| Borrar (icono de papelera) | borra los logs o las expectativas, o restablece el servidor | |
| Configuración del servidor (icono de engranaje) | pestaña **Servidor**: los puertos, con **Abrir otro puerto**, la versión, **Usar como proxy** con el certificado de la CA para descargar, y la **Configuración efectiva** con el origen de cada valor, filtrada por nombre; pestaña **Ajustes**: las propiedades comunes, agrupadas, que cambias mientras el servidor se ejecuta | [Configuración](configuration.md) |
| Herramientas | el [menú Herramientas](#menú-herramientas) | |
| Nuevo espacio de trabajo (icono más) | añade un [espacio de trabajo](#varias-investigaciones-o-varios-servidores) | |
| Tema (icono del sol) | **Oscuro**, **Claro** o **Según el sistema** | |
| Atajos de teclado | lista los [atajos](#mantener-la-vista-legible) | |
| Idioma | inglés, ruso, chino o español | |

### Menú Herramientas

El menú **Herramientas** abre cuadros que no pertenecen a ninguna vista: crean mocks a partir de una fuente, comparan o
cambian el servidor. Cada uno se abre sobre la vista actual y la conserva.

| Herramienta | Qué hace | Más |
| --- | --- | --- |
| Reloj del servidor | la hora que ven los mocks del servidor: **Congelar ahora**, **Adelantar** una cantidad de milisegundos a horas mientras está congelado, **Volver a la hora real** | [Control del reloj](clock-control.md) |
| Explicar solicitudes sin coincidencia | las últimas peticiones que nada respondió, con las expectativas más cercanas y una corrección que aplicar | [Diagnóstico de coincidencias](troubleshooting-matching.md) |
| Probador de matchers | prueba un matcher de peticiones con una petición de ejemplo: escribe el matcher como JSON, o **Tomarlo de un mock**, y **Rellenar el ejemplo desde el criterio** | [Diagnóstico de coincidencias](troubleshooting-matching.md) |
| Importar OpenAPI, Importar WSDL, Importar un esquema GraphQL | el formulario de [importación](#importar), iniciado en ese formato | [OpenAPI y WSDL](openapi.md), [GraphQL](graphql.md) |
| Contratos Pact | **Exportar** los mocks activos como un contrato Pact, **Verificar** que sirven las interacciones de un contrato, **Importar** un contrato | [Pact](pact.md) |
| AsyncAPI | **Estado** del mock del broker, **Cargar una especificación**, **Mocks HTTP** a partir de los canales de una especificación, **Verificar mensajes** consumidos en un canal | [AsyncAPI](asyncapi.md) |
| Proveedor OIDC simulado, Proveedor SAML simulado, Proveedor SCIM simulado | un cuadro para los tres: los endpoints de un proveedor de identidad con sus rutas y tokens, una sección **Fallos** que lo rompe a propósito (tokens y aserciones caducados o manipulados, un emisor o audiencia incorrectos) y **Crear el proveedor** | [OAuth 2](oauth2.md), [SAML](saml.md), [SCIM](scim.md) |
| Recurso CRUD | una colección REST en una ruta base que conserva lo que se le envía con POST, con elementos iniciales e ids numéricos o UUID | [Almacén de datos CRUD](crud-data-store.md) |
| Almacén de archivos | archivos que los mocks leen y sirven: **Añadir un archivo** escribiéndolo o desde tu equipo, **Ver** y **Eliminar** | [Almacenamiento de archivos](file-storage.md) |
| Diferencia entre dos peticiones | los campos en que dos peticiones difieren, dadas como JSON, con cabeceras que omitir | |
| Comparar con una línea base | las expectativas añadidas, eliminadas y cambiadas entre un arreglo de línea base y un segundo arreglo; sin segundo conjunto, la línea base se compara con las peticiones que recibió el servidor | |

### Primeros pasos

La primera vista: seis mosaicos, cada uno con un botón hacia la vista para una tarea. **Mocks** (**Crear un mock**, o
**Importar OpenAPI**) abre [Mocks](#mocks); **Proxy de depuración** (**Inspeccionar el tráfico**) abre
[Tráfico](#tráfico); **Puntos de interrupción** (**Poner un punto de interrupción**), **Caos** (**Añadir caos**),
**Rendimiento** (**Lanzar una prueba de carga**) y **Optimización de LLM** (**Abrir el informe**) abren sus vistas.
Debajo, **Más** enlaza con las vistas que los mosaicos no nombran, y **Documentación** con esta documentación en el
idioma del panel. Cuando el servidor ya tiene expectativas o peticiones grabadas, un aviso dice cuántas, con **Abrir la
vista en vivo**; el panel nunca abandona esta vista por sí solo.

![La vista Get Started: seis mosaicos, cada uno con un botón que lleva a la vista de una tarea](../../../../site/src/assets/dashboard/es/get-started.png)

### Mocks

Crea y edita expectativas. Las existentes se listan a la izquierda bajo **Mocks existentes**, con búsqueda por ruta o
id, con **Nuevo** para empezar de cero; elige una para editarla en el sitio. Sobre el editor hay tres pestañas:
**Crear**, **Importar** y **Escenarios**, que es la vista [Escenarios](#escenarios).

![La vista Mocks: la lista de mocks existentes a la izquierda y el formulario Create con una revisión generada a la derecha](../../../../site/src/assets/dashboard/es/composer.png)

El formulario **Rápido** pide un método, una ruta, un estado, un tipo de contenido y un cuerpo, y escribe un mock HTTP.
El formulario **Avanzado** muestra la expectativa entera, y cambia a él cuando editas una existente. Un campo para el
que el formulario no tiene control se conserva tal cual y se lista (**Se conservan N campos que este formulario no
muestra**), y puedes quitar uno. **Tipo** elige lo que crea el formulario Avanzado:

| Tipo | Simula |
| --- | --- |
| **HTTP** | cualquier respuesta HTTP, reenvío u otra acción |
| **gRPC** | un método gRPC, elegido entre los servicios que conoce el servidor: el matcher es `POST` en la ruta del método, y un cuerpo JSON se convierte en el mensaje de respuesta; **Subir un conjunto de descriptores** añade servicios ([gRPC](grpc.md)) |
| **DNS** | una respuesta DNS: el nombre, el tipo y la clase de registro, el código de respuesta, y los registros de respuesta, autoridad y adicionales, uno por línea ([DNS](dns.md)) |
| **Conversación LLM** | una conversación guionizada de varios turnos con un proveedor de LLM ([Simulación de respuestas LLM](llm-response-mocking.md)) |
| **Herramientas MCP** | lista los mocks que responden con una respuesta como herramientas ofrecidas a clientes MCP, para elegir y editar ([Herramientas MCP](mcp-tools.md)) |

**Importar en su lugar…** cambia a la pestaña [Importar](#importar).

**HTTP, en el formulario Avanzado.** De arriba abajo:

1. **Petición que debe coincidir**: método (`ANY`), ruta, cabeceras, parámetros de consulta, cookies, parámetros de ruta
   (se puede añadir un matcher de fecha y hora), el **Cuerpo de la petición** (texto, JSON, expresión regular, XML,
   XPath, JSONPath, esquema JSON o XML, campos de formulario, multipart, consulta GraphQL, regla WASM, binario y más,
   cada uno con sus propios campos), **Conexión** (HTTP o HTTPS), id, dirección del cliente, y **Orden y límites**:
   **Prioridad (la mayor primero)**, **Veces que responde** y **Vive durante (segundos)**. Un `!` antes del método o
   de la ruta coincide con todo lo demás.
2. **Qué hace**: **Responder** (estado, retraso, cabeceras, cuerpo), **Reenviar** (host, puerto, esquema), **Fallar**
   (cortar la conexión o enviar bytes corruptos), **Plantilla de respuesta**, **Plantilla de reenvío**, o **Callback,
   flujo, binario…** para las demás: un callback de clase o de cliente, reenvío con cambios, reenvío con alternativa,
   reenvío y validación, server-sent events, WebSocket, binario, flujos gRPC.
3. Partes opcionales: **Webhooks** que el servidor envía antes o después de responder, **Pasos** que se ejecutan en
   orden (uno responde al cliente), **Escenario** (el nombre del escenario, el estado en que se aplica, el estado al que
   pasa), **Capturar en el estado del escenario**, **Coincidir con un JWT**, y **Caos** solo para este mock.
4. **Revisión**: la expectativa como código en pestañas para JSON, Java, Node.js, Python, Go, C#, Ruby, Rust y `curl`;
   al editar, una pestaña **Cambios** muestra lo que cambiaste respecto a la expectativa almacenada.

Bajo la revisión, **Registrar** crea la expectativa (**Actualizar** guarda una edición). Un aviso la nombra entonces,
con un chip **N avisos de revisión** cuando el servidor encontró problemas, **Verlo en la vista en vivo** y **Añadir
otro**. **Probar** deriva una petición que el mock debería cumplir, te deja editarla y la dirección a la que va, la
envía desde tu navegador y muestra la respuesta (un servidor en otro origen debe permitir CORS). **Probar la
coincidencia** averigua en el navegador, sin enviar nada, si una petición de ejemplo coincidiría, campo por campo;
donde solo el servidor puede saberlo, dice que no está seguro.

**Fragmentos de plantilla.** Con una plantilla de respuesta como acción, **Insertar:** ofrece expresiones para el motor
que elegiste: el método, la ruta, una cabecera, una cookie, un parámetro de consulta, el cuerpo de la petición, la hora
actual, un número aleatorio, un UUID, un valor de escenario y un esqueleto de respuesta o petición. Este servidor no
tiene motor de JavaScript: una plantilla de JavaScript falla cuando se sirve
([Plantillas de respuesta](response-templates.md)).

**Probar la plantilla** renderiza la plantilla con una petición de ejemplo sin registrar nada: elige **Petición
grabada** o escribe una como JSON. Muestra si servir la plantilla funcionaría, el resultado renderizado y, en caso de
fallo, el mensaje con su línea y columna; los avisos llevan su posición. El servidor ejecuta unas pocas pruebas a la vez
y dice cuándo está ocupado, y una plantilla que tarda demasiado **se quedó sin tiempo**.

**Conversación LLM.** **Conversaciones LLM en el servidor** las lista por nombre y número de turnos, con **Nueva
conversación**. Descríbela por el **Endpoint** (proveedor, ruta, modelo opcional), un valor opcional de cabecera,
parámetro de consulta o cookie de **Una conversación por** que mantiene separadas las sesiones concurrentes, y los
**Turnos**. Un turno tiene una condición (**Tras este número de respuestas**, texto que contiene o con el que coincide
el último mensaje, su rol, un resultado de herramienta, incluso su significado) con un paso opcional **Normalizar**, y
la respuesta: texto, llamadas a herramientas, un esquema de salida opcional, motivo de parada, un error en su lugar,
**Enviar la respuesta en streaming** con su **Ritmo del flujo**. **Añadir un turno** añade más; la revisión muestra la
conversación como JSON, Java o una llamada MCP, y **Reemplazar por N turnos** o **Actualizar** la guarda.

#### Importar

El mismo formulario que la pestaña **Importar** de la [Biblioteca](#biblioteca). Añade expectativas y conserva las que
ya hay. Da el documento como **Pegar**, **URL** o **Archivo**, y elige el **Formato**, o **Detectar el formato**:

| Formato | Qué crea |
| --- | --- |
| Expectativas (JSON) | las expectativas, exactamente como se exportaron; una con un id existente lo reemplaza (`PUT /mockserver/expectation`) |
| OpenAPI | una expectativa por operación, con su respuesta de ejemplo; se pueden elegir ejemplos con nombre por operación; un documento que incumple las reglas lista sus problemas (`PUT /mockserver/openapi`) |
| WSDL | una expectativa por operación SOAP, con una plantilla de respuesta XML (`PUT /mockserver/wsdl`) |
| Esquema GraphQL | expectativas que responden a las consultas en la **Ruta a la que llegan las consultas**, `/graphql` por defecto |
| HAR | una expectativa por entrada del archivo |
| Colección de Postman | una expectativa por petición, con su respuesta de ejemplo guardada |
| Contrato Pact | una expectativa por interacción |
| Stubs de WireMock, imposters de Mountebank, entorno de Mockoon | una expectativa por stub, respuesta de imposter o ruta |
| AsyncAPI | carga los canales y ejemplos en la vista [Asíncrono](#asíncrono) |
| Conjunto de descriptores gRPC | carga los servicios en la vista [gRPC](#grpc) |
| Tráfico grabado (NDJSON) | devuelve las peticiones grabadas al log, para la verificación y la vista Tráfico |

Las opciones incluyen **Unir duplicados**, **Convertir los ids de las rutas en patrones** y **Ocultar secretos (tokens,
contraseñas)** donde el formato las tiene. El resultado dice cuántas expectativas se crearon, lista lo que el importador
dejó fuera y muestra **N avisos de revisión** cuando corresponde. [Importar expectativas](importing-expectations.md)
cubre cada formato.

### Escenarios

Muestra las máquinas de estados que recorren las expectativas vinculadas a un escenario ([Escenarios con
estado](stateful-scenarios.md)), el mismo panel que la pestaña **Escenarios** de la vista Mocks. **Escenarios del
servidor** los lista con sus estados actuales; un escenario aparece cuando un mock lo nombra, o cuando fijas aquí su
estado. Para el que eliges: **Ahora: <state>**, un diagrama de los estados y las transiciones entre ellos, y tarjetas
que listan cada estado con los mocks vinculados a él, como `METHOD /path` y lo que hacen con el estado. **Editar** en un
mock lo abre en Mocks. **Fijar el estado** pide un estado y, opcionalmente, un retraso y un **Estado siguiente**: con
ambos, el servidor avanza por sí mismo cuando termina el retraso, y una cuenta atrás lo muestra. **Provocar una
transición** mueve el escenario de inmediato, como lo haría una petición que coincidiera. Ambos preguntan antes. La
lista se actualiza cada cinco segundos.

![La vista Scenarios, con las máquinas de estados por las que avanzan las expectativas ligadas a escenarios](../../../../site/src/assets/dashboard/es/scenarios.png)

### gRPC

Lista los servicios gRPC que describen los descriptores cargados: cada método con sus tipos de mensaje de entrada y
salida y su clase (unario, streaming del servidor, streaming del cliente, streaming bidireccional), y el estado de
salud del servicio. **Subir un conjunto de descriptores** añade servicios; también lo hace la pestaña **Descriptores
gRPC** de la [Biblioteca](#biblioteca), `PUT /mockserver/grpc/descriptors`, o un directorio fijado al arrancar
([gRPC](grpc.md)). La vista se actualiza cada cinco segundos.

![La vista gRPC, con los servicios que describen los descriptores cargados](../../../../site/src/assets/dashboard/es/grpc.png)

### Asíncrono

El estado del mock del broker AsyncAPI ([AsyncAPI](asyncapi.md)), actualizado cada cinco segundos. Un chip dice **Sin
especificación cargada**, **Solo especificación, sin broker** o **Broker conectado**, otro nombra la especificación
cargada y su versión, con el número de canales, publicadores, suscriptores y mensajes grabados. Debajo: los **Canales de
la especificación**, cada uno con si tiene un esquema y cuántos ejemplos, y los **Mensajes que registraron los
suscriptores**, con canal, clave, carga útil, si es válido según el esquema y la hora, filtrados por un cuadro.
**Cargar una especificación AsyncAPI** y las demás tareas de AsyncAPI están en el [menú Herramientas](#menú-herramientas),
o en `PUT /mockserver/asyncapi`; los mensajes aparecen cuando los consumidores están activados en la configuración del
broker y se publican mensajes.

![La vista Async, con el estado del mock del broker AsyncAPI](../../../../site/src/assets/dashboard/es/async.png)

### Tráfico

Toda petición HTTP capturada, simulada o reenviada, en una lista a la izquierda, y la seleccionada completa a la
derecha; arrastra la barra entre ellas para cambiar el tamaño. Una fila muestra la hora, un chip para el tráfico de LLM
y MCP (**Anthropic**, **OpenAI**, **Gemini**, **Ollama**, **Bedrock**, **MCP**), el método, el host y la ruta, el
modelo y el número de tokens de una llamada a un LLM, el estado y lo que tardó. Las teclas de flecha se mueven entre
filas. La vista tiene su propio chip **Siguiendo**, un cuadro de búsqueda (`status:5xx`, `host:`, `kind:`, `model:`,
`/regex/`), el **Filtro de peticiones**, y una fila de chips de **Hosts** que fijan la búsqueda a un host. Un chip **N
sin coincidencia** abre la explicación de las peticiones recientes sin coincidencia, y una petición con un `404` tiene
los botones de [Averiguar por qué una petición no coincidió](#averiguar-por-qué-una-petición-no-coincidió).

![La vista Traffic, con las peticiones registradas y una de ellas abierta](../../../../site/src/assets/dashboard/es/traffic.png)

La casilla de cada fila la marca. Con filas marcadas, una barra ofrece **Comparar las dos** (exactamente dos), **Añadir
al grupo de comparación**, **Borrar N del log** y **Desmarcar todo**. Borrar elimina la petición del log del servidor
por su forma, así que una petición idéntica a su lado también se va; pregunta antes. **Añadir al grupo de comparación**
pone una petición en el **Grupo de comparación**, que conserva filas mientras la lista avanza; marca dos allí y
**Comparar las dos marcadas**.

**Convertir en mocks…** convierte el tráfico grabado en expectativas activas: el servidor toma el tráfico grabado que
coincide con el **Método** y la **Ruta** que indiques (cualquiera por defecto), puede unir en un solo mock las
peticiones que difieren solo en sus valores, y puede reemplazar ids y fechas en las rutas por patrones. El resultado
dice cuántos mocks creó, con un botón para abrir Mocks.

El panel de detalle tiene pestañas que dependen del tráfico:

| Tráfico | Pestañas |
| --- | --- |
| toda petición | **Solicitud** (cabeceras, parámetros de consulta, cookies, cuerpo), **Respuesta**, **JSON sin procesar** |
| llamada a un LLM | **Conversación** (los mensajes como transcripción, con cada llamada a herramienta y su resultado), **Turnos guionizados** (el predicado y la respuesta de cada turno, cuando respondió una conversación guionizada), **Eventos del flujo** (cada evento de una respuesta en streaming) |
| MCP | **MCP** (el método JSON-RPC, la herramienta, los parámetros, el resultado o el error) |

Sobre las pestañas, una franja muestra el estado, el host, el proveedor, el modelo, los tokens y el coste estimado de
una llamada a un LLM, y una barra de **Tiempos** con el tiempo de conexión, espera y recepción y todo retraso del mock,
caos inyectado o punto de interrupción. Los botones de debajo: **Reenviar**, **Repetir…**, **Capturar como mock**,
**Crear a partir de esto**, **Verificar esta solicitud**, **Añadir al grupo de comparación** y **Copiar como curl**,
con **¿Por qué no coincidió?** y **Generar un stub** para una petición sin coincidencia.

**Capturar como mock** abre un formulario que crea una expectativa que responde a la siguiente petición igual:
**Qué simular** (**Una respuesta HTTP**, o **Una respuesta de LLM** con proveedor, modelo, texto, llamadas a
herramientas y tokens), con qué precisión deben coincidir las peticiones (**Exacta**, **Moderada** o **Amplia**), el
estado y el cuerpo, y una vista de lo que cambió respecto al intercambio grabado; **Registrar el mock** lo crea, y el
código puede copiarse como JSON, Java o una llamada MCP.

#### Comparar dos peticiones

Marca dos peticiones y haz clic en **Comparar las dos**: el cuadro lista cada campo que difiere con los dos valores y
si existe **solo en la primera**, **solo en la segunda** o **difiere**, los cuerpos línea a línea, o dice que las
peticiones no difieren. El servidor calcula la diferencia; la API REST acepta las mismas dos peticiones:

```bash
curl -s -X PUT http://localhost:1080/mockserver/diff -d '{
  "expected": { "method": "GET", "path": "/inventory/42" },
  "actual": { "method": "GET", "path": "/inventory/7", "headers": { "Accept": ["application/json"] } }
}'
```

```text
{
  "diffCount" : 2,
  "identical" : false,
  "diffs" : [ {
    "actualValue" : "/inventory/7",
    "diffType" : "CHANGED",
    "expectedValue" : "/inventory/42",
    "field" : "path"
  }, {
    "actualValue" : "application/json",
    "diffType" : "ADDED",
    "field" : "header.accept"
  } ]
}
```

#### Reproducir una petición

**Reenviar** en el panel de detalle abre un cuadro que dice que el servidor enviará la petición de nuevo, de verdad, al
host que nombra; **Enviarla** lo hace y muestra la respuesta, y **Reenviar de nuevo** la repite. Úsalo para ver si un
servicio real sigue respondiendo como antes, o como lo hace el mock. La envía el servidor, mediante
`PUT /mockserver/replay`, que acepta la petición y responde con la respuesta que obtuvo. Reproducir la petición del
artículo 42 contra este mismo servidor:

```bash
curl -s -X PUT http://localhost:1080/mockserver/replay -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } }
}'
```

Una reproducción va adonde puede ir un reenvío: con `forwardProxyBlockPrivateNetworks` activado, un destino en una
dirección de loopback o privada se rechaza con `403` y el motivo, que el cuadro muestra. Un cuerpo de más de 10 MiB,
enviado o recibido, no se devuelve; el error lo dice (la petición se envió de todos modos).

**Repetir…** envía la petición varias veces: **Veces** (de 1 a 1000), **A la vez** (de 1 a 20) y **Pausa entre envíos,
ms**. El cuadro advierte de que cada envío es una petición real a su destino. Una barra de progreso cuenta lo enviado,
las respuestas por estado y los fallos, **Cancelar** detiene, y el resultado da el tiempo mediano. Cada envío es una
reproducción.

### Traza

Agrupa el tráfico de LLM del flujo en vivo en ejecuciones para seguir un agente de principio a fin. La pestaña
**Trazas** dibuja un carril por ejecución: la sesión de una conversación guionizada, llamada `<conversación>, sesión
<valor>` (`weather-agent, sesión agent-A`), o si no un host de destino; las peticiones sin ninguno van bajo **Sin sesión
ni host**. Cada carril muestra sus peticiones en orden, la conversación completa, los turnos guionizados, y sus tokens y
coste estimado; **Grafo de llamadas** pide al servidor que explique la ejecución y la dibuja, con el código fuente
Mermaid para **Copiar**. **Filtrar trazas** acepta un escenario, sesión o host. La pestaña **Comparar** pone dos
ejecuciones una al lado de la otra, **Paso a paso** en el navegador (dónde se separan, llamadas a herramientas
añadidas o eliminadas, el cambio de tokens y coste) o como la **Diferencia de prompts en el servidor**.

![La vista Trace con las pestañas Traces y Compare, vacía hasta que llega tráfico de LLM](../../../../site/src/assets/dashboard/es/sessions.png)

### Métricas

Muestra las métricas del servidor, con `metricsEnabled` activado; sin él, la vista lo dice, nombra la propiedad y su
variable de entorno, y **Activar métricas** las activa hasta que el servidor se reinicia
([Observabilidad](observability.md)). La vista las lee cada pocos segundos y muestra:

![La vista Metrics, con las métricas del servidor](../../../../site/src/assets/dashboard/es/metrics.png)

- **Peticiones recibidas**, **Coincidentes**, **Sin coincidencia**, **Reenviadas** y **Rendimiento**, y la latencia
  **p50**, **p95** y **p99**, estimadas a partir del histograma de duración de las peticiones. Dos gráficos,
  **Peticiones por lectura** y **Latencia p95**, aparecen tras dos lecturas.
- **Caos**: las reglas activas de caos de servicio y los fallos inyectados por tipo, las **Paradas automáticas** y los
  fallos de LLM y activaciones del presupuesto de coste.
- **Expectativas activas por acción**, **Llamadas a herramientas MCP** y **Mensajes asíncronos**.
- **Capacidad**: la ocupación y los bytes del log de eventos, el almacén de expectativas y la cola de aceptación.
- **Proceso del servidor**: memoria residente, tiempo de CPU, conexiones abiertas, archivos e hilos.

Las cifras en bruto están en `GET /mockserver/metrics`.

### Verificar

Verifica las peticiones grabadas sin código de prueba ([Verificación](verification.md)). **Una petición** acepta un
matcher de peticiones y **Veces**: **al menos**, **como máximo**, **exactamente** o **entre**; **Peticiones en orden**
acepta dos o más pasos que deben haber llegado en ese orden, con cualquier cosa entre medias. Un matcher tiene un
método, una ruta (o una expresión regular) y, bajo **Cabeceras, parámetros y cuerpo**, líneas de cabecera
(`Name: value`), líneas de consulta (`name=value`) y un cuerpo, que coincide como JSON que el cuerpo contiene o, si no,
como texto en cualquier parte del cuerpo; un campo en blanco coincide con todo. **Respuesta** exige opcionalmente que
también coincida la respuesta: su estado puede ser un valor (`201`), una clase (`4xx`) o una comparación (`>= 500`).
Comprueba las respuestas del tráfico proxificado o reenviado y de las peticiones que respondió una expectativa; el `404`
propio del servidor ante una petición sin coincidencia no se cuenta. El cuadro **Filtro rápido** rellena los campos a partir de los términos `method:`, `path:`,
`host:` y `status:`. Una línea de cabecera o de consulta sin su `:` o `=` se marca y detiene la comprobación, de modo
que un error tipográfico nunca pasa. Un fallo muestra el informe del servidor; **Como código** muestra la verificación
para los clientes Java, Node.js, Python, Go, C#, Ruby y Rust, JSON y `curl`. Un botón **Verificar esta solicitud** en
otras partes del panel rellena este formulario.

![La vista Verify, para verificar peticiones registradas sin código de prueba](../../../../site/src/assets/dashboard/es/verification.png)

### Contrato

Comprueba un servicio o tráfico grabado frente a un documento OpenAPI, dado como una URL, una ruta de archivo en el
servidor, el propio documento como YAML o JSON, o un archivo de tu equipo ([Pruebas de contrato](contract-testing.md)):

![La vista Contract, para comprobar un servicio o el tráfico registrado frente a un documento OpenAPI](../../../../site/src/assets/dashboard/es/contract.png)

- **Un servicio en marcha**: la **URL base del servicio** y opcionalmente un **ID de operación**; **Probar el servicio**
  envía una petición de ejemplo por cada operación y comprueba el estado, las cabeceras y el cuerpo de cada respuesta
  frente al documento.
- **Tráfico grabado**: solo el documento. **Validar el tráfico** comprueba cada petición y respuesta que el servidor ha
  grabado y no llama a nada, y lista método, ruta, operación, estado y los errores de petición y respuesta, con los
  totales.

### SLO

Comprueba objetivos de nivel de servicio frente a las peticiones reenviadas que muestreó el servidor, con
`sloTrackingEnabled` activado; con él desactivado, la vista ofrece **Empezar a muestrear**. Da un **Nombre**, hasta
dónde **Mirar atrás**, en segundos, las **Muestras mínimas**, opcionalmente unos **Hosts de destino**, y uno o más
objetivos, cada uno un **Indicador** (latencia p50, p95 o p99, o la tasa de errores), una **Comparación** y un
**Umbral**. **Verificar** muestra un **Veredicto** (**Cumple**, **Fallo** o **No concluyente**) y, para cada objetivo,
lo observado.

![La vista SLO, para comprobar objetivos de nivel de servicio con una muestra de peticiones reenviadas](../../../../site/src/assets/dashboard/es/slo.png)

### Deriva

Lista dónde un mock ya no coincide con el servicio real: cuando el servidor reenvía una petición que una expectativa
también respondería, compara las dos respuestas y registra cada diferencia. Una fila tiene la expectativa, el tipo de
deriva (código de estado, un campo añadido, eliminado o cambiado de tipo, una cabecera añadida, eliminada o cambiada,
tiempo de respuesta), el campo, los valores **Simulado** y **Real**, una gravedad (**incompatible**, **aviso** o
**informativa**), una confianza y la hora. Filtra por expectativa, y **Editar esta expectativa en Mocks**; **Borrar…**
vacía la lista tras confirmar. La lista se actualiza cada cinco segundos ([Detección de deriva](drift-detection.md)).

![La vista Drift, con la lista de puntos en los que un mock ya no coincide con el servicio real](../../../../site/src/assets/dashboard/es/drift.png)

### Caos

Fallos para las peticiones que el servidor reenvía a un host, de modo que una dependencia falle o se ralentice durante
un tiempo ([Pruebas de caos](chaos-testing.md)). La vista lee el servidor cada cuatro segundos. De arriba abajo:

![La vista Chaos, para inyectar fallos en las peticiones reenviadas a un host](../../../../site/src/assets/dashboard/es/chaos.png)

- **Caos rápido**: un host de destino, **Errores 500**, **Latencia +3 s** o **Reinicios de conexión**, y la proporción
  de peticiones afectadas, **Activado** o **Desactivadas**.
- **Parada automática**: **Activada** o **Desactivadas**, con un **Umbral de errores, %** y una **Ventana, segundos**;
  desactiva todos los fallos cuando la tasa de errores cruza el umbral.
- **Caos de servicio HTTP**: **Hosts con caos**. Da el host y cualquiera de los fallos siguientes bajo **Errores**,
  **Cuerpo**, **Tiempos**, **Cuándo** y **Cuota**; un campo en blanco no es un fallo. **Iniciar caos** los envía como un
  solo perfil con `PUT /mockserver/serviceChaos`; **Editar** carga de nuevo un perfil, **Guardar** lo reemplaza entero, y
  **Quitar** o **Quitar todos** los termina. Una columna muestra el tiempo de vida de cada perfil.
- **Caos de gRPC** (por servicio, un estado, retraso, cuota, tráileres corruptos) y **Salud de gRPC** (qué responde el
  servicio de salud para cada servicio, para las sondas de disponibilidad).
- **Caos de TCP**: fallos en los bytes de cada conexión a un host, con **Ajustes predefinidos** (**Congestionada**,
  **Caído**, **Fragmentada**, **3G**, **EDGE**, **Restablecer**, **Satélite**).
- **Desalojo del nodo**: representa el vaciado de un nodo sin detener nada.
- **Experimentos**.

| Campos | Fallo |
| --- | --- |
| **Estado de error**, **Probabilidad de error**, **Retry-After** | responder con este estado en lugar de reenviar, para esta proporción de peticiones, con esta cabecera `Retry-After` |
| **Probabilidad de corte** | cerrar la conexión sin responder, para esta proporción de peticiones |
| **Latencia, ms** | esperar este tiempo antes de cada respuesta |
| **Semilla** | fijar los sorteos aleatorios, para que una ejecución pueda repetirse |
| **Truncar en** | cortar el cuerpo en esta proporción de su longitud |
| **Cuerpo malformado** | corromper el cuerpo |
| **Tamaño de fragmento, bytes**, **Pausa entre fragmentos, ms** | enviar el cuerpo en fragmentos de este tamaño, con esta pausa entre ellos |
| **Nombre de cuota**, **Límite de cuota**, **Ventana de cuota, ms**, **Estado de cuota** | un límite de frecuencia de ventana fija: superado el límite dentro de la ventana, responder con el estado (`429` salvo que se fije otro); los perfiles con el mismo nombre comparten un contador |
| **Éxitos iniciales**, **Peticiones fallidas** | dejar pasar las primeras N peticiones, fallar las M siguientes y luego recuperarse |
| **Caída tras, ms**, **Duración de la caída, ms** | empezar los fallos este tiempo después de la primera coincidencia y detenerlos tras la duración |
| **Rampa, ms** | subir las probabilidades desde cero hasta sus valores durante este tiempo |
| **Errores de GraphQL**, **Mensaje de error GraphQL**, **Código de error GraphQL**, **Anular data** | responder con un arreglo `errors` de GraphQL, el código bajo `extensions.code`, y `data` fijado en `null` |
| **Tiempo de vida, segundos** | quitar el perfil tras este tiempo, para que un fallo olvidado no pueda romper pruebas posteriores |

Un perfil de host se aplica a toda petición reenviada cuya cabecera `Host` nombra el host, salvo que su expectativa
tenga caos propio (la sección **Caos** del formulario Avanzado).

**Experimentos** ejecuta etapas una tras otra, cada una un perfil en un host durante un tiempo: 30 segundos de latencia,
luego 30 segundos de errores. En el **Editor de experimentos**, ponle nombre, añade etapas (**Duración, s**, **Host**,
**Estado de error**, **Probabilidad de error**, **Latencia, ms**, **Probabilidad de corte**), opcionalmente **Volver a
empezar tras la última etapa**, e **Iniciar experimento**; **Experimento actual** muestra la etapa, su progreso y el
tiempo transcurrido, y **Detener** lo termina. Se ejecuta un experimento a la vez, y sus fallos se eliminan cuando
termina. **Guardar con este nombre** lo conserva bajo **Experimentos guardados**, y **Ejecuciones anteriores** lista
cómo terminó cada uno: **completado**, **detenido**, **interrumpido: objetivo incumplido** (un experimento con
criterios SLO, fijados mediante la API REST), **detenido: demasiados errores** (la parada automática), o **no iniciado:
línea base no saludable** ([Configuración](configuration.md)).

**Desalojo del nodo** representa el vaciado de un nodo o la recuperación de una instancia Spot: el servidor rechaza las
peticiones nuevas y deja terminar las que están en curso, mientras el plano de control sigue respondiendo. El **Modo**
es **503 y GOAWAY**, **solo 503** o **solo HTTP/2 GOAWAY**; **Vaciado, segundos** es el tiempo del que disponen las
peticiones en curso. La vista muestra el estado (**inactivo**, **vaciándose**, **vaciado**), las peticiones en curso y
el tiempo de vaciado restante; **Detener** lo termina ([Pruebas de caos en Kubernetes](chaos-kubernetes.md)).

### Rendimiento

Construye, ejecuta y vigila escenarios de carga que el servidor envía a un destino ([Inyección de carga](load-injection.md)),
una vez que `loadGenerationEnabled` está activado. Hasta entonces la vista dice **La generación de carga está
desactivada**, y **Activar la generación de carga** la activa hasta que el servidor se reinicia.

![La vista Performance, para construir, ejecutar y observar escenarios de carga](../../../../site/src/assets/dashboard/es/performance.png)

**Escenarios registrados** los lista con su estado, peticiones enviadas y fallidas, p95 y veredicto, con **Empezar**,
**Detener**, **Editar** y **Eliminar** para cada uno e **Iniciar N seleccionados** para varios. Debajo, tres pestañas:

- **Crear** y **Editar** contienen el escenario, como un **Formulario** o como **JSON** (la definición que acepta
  `PUT /mockserver/loadScenario`). El **Perfil de carga** es **Usuarios virtuales constantes**, **Rampa de usuarios
  virtuales**, **Subir y mantener**, **Pico**, **Escalera**, **Ritmo de solicitudes constante**, o **Etapas
  explícitas**: etapas de **Usuarios virtuales**, **Tasa de llegada** o **Pausa**, cada una con una rampa opcional cuya
  **Curva** es **Lineal**, **Cuadrática** o **Exponencial**. Las duraciones están en milisegundos. Luego los **Pasos**
  que cada usuario virtual envía por iteración (método, ruta, destino, cuerpo, cabeceras, una pausa posterior, un peso),
  con **Capturas** opcionales de un valor de una respuesta para pasos posteriores y **Comprobaciones** de cada
  respuesta; **Ritmo**, un **Alimentador de datos** de filas de datos de prueba, **Etiquetas** y **Umbrales**: una cifra
  (percentiles de latencia, tasa de errores, rendimiento, comprobaciones fallidas), lo que **Debe ser** y un límite, con
  **Detener la ejecución en cuanto falle un umbral**. **Registrar** añade el escenario, **Registrar y ejecutar** también
  lo inicia, y **Como código** lo muestra como JSON, `curl` o código para los clientes Java, Node.js, Python, Go, C#,
  Ruby y Rust.
- **Generar desde OpenAPI** y **Generar desde la grabación** crean un escenario con un paso por operación o por
  petición grabada, y lo registran de inmediato.
- **Ejecutar y seguir** muestra cada escenario en ejecución: su etapa, progreso, tiempo transcurrido, **Enviadas**,
  **Correctas**, **Fallidas**, tasa de errores y la latencia p95 y p99, con gráficos de los últimos dos minutos de
  **Solicitudes por segundo**, **Latencia**, **Usuarios virtuales**, **Errores, %** y peticiones en curso (la última
  necesita las métricas activadas); un total entre escenarios; y **Ejecuciones anteriores**, con los umbrales de cada
  ejecución y su informe para descargar como **Informe (JSON)** o **Informe (JUnit)**.

Eliminar un escenario, y **Eliminar todos**, preguntan antes, y detienen un escenario en ejecución. La API REST hace lo
mismo: `PUT /mockserver/loadScenario`, `PUT /mockserver/loadScenario/start`, `PUT /mockserver/loadScenario/stop` y
`DELETE /mockserver/loadScenario`, que detiene y elimina todo. Con `sloTrackingEnabled` activado, una ejecución también
registra muestras SLO.

### Optimización de LLM

Lee el tráfico de LLM que el servidor ha reenviado o grabado y ordena lo que reduciría el coste y la latencia, sin
cambiar nada ([Optimización de IA](ai-optimisation.md)). Elige una **Sesión**, o **Todo el tráfico**; los mosaicos
suman el **Gasto**, las **Llamadas**, los **Tokens de entrada**, los **Tokens de salida**, los **Aciertos de caché**,
las **Resueltas a la primera** y la **Latencia total**, con un **Veredicto** (**Copiar el veredicto**). Las
**Oportunidades** son tarjetas con una gravedad (**Alta**, **Media**, **Baja**), una explicación, cómo corregirlo y el
ahorro: el mismo prompt de sistema enviado una y otra vez (un caso para la caché de prompts), contexto grande sin
cambios en cada turno, consultas de herramientas que podrían ser respuestas fijas, resultados de herramientas
sobredimensionados, la misma llamada dos veces seguidas, salidas largas. **Copiar el encargo** las copia como Markdown;
**Descargar el informe** guarda el JSON completo. Una nota avisa cuando llegó tráfico nuevo desde que se hizo el
informe; **Actualizar** lo lee de nuevo. Los costes se estiman a partir de precios de lista.

![La vista LLM Optimise, con los cambios que reducirían el coste y la latencia del LLM, ordenados](../../../../site/src/assets/dashboard/es/optimise.png)

### Estado de MCP

Cómo van los servidores MCP a los que llaman tus herramientas con proxy, a partir de los intercambios JSON-RPC del
flujo en vivo: una fila por servidor (por host), con el número de llamadas, la proporción de errores (errores HTTP,
errores JSON-RPC y llamadas fallidas), la latencia mediana, p95 y la más lenta, y el método más lento. Un servidor cuyo
p95 supera el umbral se marca como lento, uno con llamadas fallidas se marca como con errores
([Herramientas MCP](mcp-tools.md)).

![La vista MCP Health, con una fila por servidor MCP y sus cifras de llamadas y errores](../../../../site/src/assets/dashboard/es/mcp-health.png)

### Puntos de interrupción

Pausa peticiones, respuestas y tramas de flujo mientras pasan por el servidor, para examinarlas y decidir qué ocurre a
continuación ([Puntos de interrupción interactivos](interactive-breakpoints.md)). Tres pestañas:

![La vista Breakpoints, para pausar peticiones, respuestas y tramas de flujo](../../../../site/src/assets/dashboard/es/breakpoints.png)

- **Condiciones (N)**: qué pausar (**Método**, **Ruta (expresión regular)**, **Cabeceras**, **Parámetros de consulta**,
  **Cookies**, un rango de estado de **Estado mínimo** a **Estado máximo** que se comprueba cuando la respuesta está
  lista, y **Omitir los primeros**) y **Pausar en**: **petición**, **respuesta**, **flujo de respuesta** o **flujo
  entrante**. El cuadro de ámbito rellena el formulario a partir de los términos `method:`, `path:`, `host:` y
  `status:`. Un matcher sin ningún campo de petición pausaría todos los intercambios, así que el panel pregunta antes,
  salvo que un rango de estado lo limite. **Añadir punto de interrupción** lo registra; la tabla lista cada matcher con
  su id, patrón, rango de estado, fases y propietario (**esta página** u **otro cliente**); **Quitar** y **Quitar
  todos** los terminan. La API REST es `PUT /mockserver/breakpoint/matcher`.
- **Intercambios en vivo (N)**: las peticiones y respuestas retenidas, completas. **Continuar** deja pasar una sin
  cambios, **Modificar** la abre para cambiarla, y **Abortar** responde la petición con un `503` y no sigue adelante.
- **Flujos en vivo (N)**: las tramas retenidas en flujos SSE, gRPC, WebSocket y de suscripción GraphQL, una fila cada
  una con su dirección, flujo, posición, el método y la ruta de la petición, y el comienzo de la trama. Para cada una,
  **Continuar**la, **Modificar**la, **Descartar trama**, **Inyectar** una trama después de ella, o **Cerrar** el flujo.

Un elemento retenido sobre el que nadie actúa continúa sin cambios tras `breakpointTimeoutMillis` (30 segundos); el
panel lo dice, y si tu decisión llegó tarde, dice que no se aplicó. Un punto de interrupción necesita la conexión en
vivo para recibir lo que retiene, y avisa cuando está caída.

### Auditoría

El registro de auditoría del plano de control: quién cambió qué, lo más reciente primero. Cada entrada tiene la hora,
el método, la ruta, la operación, un resumen, la dirección de origen, el principal y cómo se estableció, y el
resultado. Contiene los cambios en las expectativas, la configuración y el estado del servidor, nunca las peticiones
que envía tu código, y nunca cabeceras ni cuerpos. Un cuadro de búsqueda filtra todas las columnas. La vista no se
actualiza por sí sola: **Actualizar** obtiene las entradas más recientes.

![La vista Audit, el registro de auditoría del plano de control, con lo más reciente primero](../../../../site/src/assets/dashboard/es/audit.png)

El registro está desactivado salvo que el servidor arranque con él activado, y la vista no puede activarlo ni
desactivarlo, para que nadie que pueda llegar al plano de control pueda desactivarlo antes de hacer un cambio:

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED=true \
  quay.io/oxidestack/mock-server:9.4.1
```

**Registrar también las lecturas** (`controlPlaneAuditReads`, modificable mientras el servidor se ejecuta) registra
también las lecturas del plano de control; una lectura que se rechazó siempre se registra.

### Biblioteca

Mueve expectativas y tráfico hacia dentro y fuera del servidor, en cinco pestañas.

![La vista Library, con pestañas para llevar expectativas y tráfico dentro y fuera del servidor](../../../../site/src/assets/dashboard/es/library.png)

**Importar** es el formulario de [importación](#importar) de la vista Mocks.

**Exportar** descarga lo que contiene el servidor. Elige **Qué exportar**, **Formato** y luego **Mostrar**, **Copiar**
o **Descargar**: las expectativas activas o las grabadas, las peticiones recibidas, las peticiones con sus respuestas, o
el log, en un formato que le encaje:

| Formato | Qué obtienes | Para |
| --- | --- | --- |
| JSON | las expectativas tal como las escribe el servidor | importarlas de nuevo, sin pérdida (`PUT /mockserver/expectation`) |
| Java, Python, Go, C#, Ruby, Rust, JavaScript, PHP | código que crea cada expectativa con el cliente | pegarlo en una prueba |
| Código de verificación | código que comprueba que el servidor recibió estas peticiones, en orden; se omiten las cabeceras | pegarlo en una prueba |
| HAR | cada elemento como una petición y una respuesta | herramientas de desarrollo del navegador, visores HAR |
| OpenAPI | una operación por método y ruta, el cuerpo de la respuesta como su ejemplo | Swagger UI, Redoc, generadores de código |
| Colección de Postman | cada elemento como una petición con su respuesta de ejemplo | Postman, Newman, Insomnia |
| Colección de Bruno (zip) | un archivo `.bru` por petición y un `bruno.json` | Bruno, descomprimido y abierto como colección |
| Entradas de log | las entradas de log de cada petición y respuesta | lectura, depuración |
| Comandos curl | un comando `curl` por petición | una shell, para enviar de nuevo el tráfico |

OpenAPI, Postman y Bruno describen peticiones y respuestas de ejemplo, así que lo que no pueden contener (un valor
negado, un cuerpo con regex, una acción de reenvío, plantilla, callback, error o LLM) se escribe como texto de relleno,
y el panel lo indica. Exporta JSON cuando necesites recuperar las expectativas sin cambios.

**Casetes** gestiona archivos de casete: archivos JSON de expectativas creadas a partir de tráfico de LLM capturado,
para confirmar en el repositorio y cargar en pruebas que no deben llamar a la API real. La lista muestra el nombre, la
ruta, el número de mocks, el último uso y el origen de cada archivo (**grabado** o **cargado**); **Grabar** escribe uno
nuevo, opcionalmente solo de algunas rutas y hosts, mediante la herramienta MCP `record_llm_fixtures`; **Cargar** carga
uno desde un **Archivo en el servidor** mediante `load_expectations_from_file`; **Descargar la lista** la guarda como
JSON. Las rutas son las de la máquina del servidor.

La lista es un registro que el servidor guarda en memoria, de los nombres y los recuentos de los archivos, no de su
contenido. Registrar una entrada no escribe ni carga ningún archivo. Su API REST:

```bash status=201,200,200
curl -s -X PUT http://localhost:1080/mockserver/cassettes -d '{"path": "fixtures/inventory.json", "expectationCount": 2, "origin": "recorded"}'
curl -s http://localhost:1080/mockserver/cassettes
curl -s -X DELETE "http://localhost:1080/mockserver/cassettes?path=fixtures/inventory.json"
```

`PUT` acepta un `path` y, opcionalmente, `filename` (la última parte de la ruta salvo que se dé), `expectationCount`
(`-1` salvo que se dé) y `origin` (`loaded` salvo que se dé), y responde `201 Created` con la entrada. `GET` responde
`{"cassettes": [...]}`. `DELETE` acepta el `path` como parámetro de consulta o en un cuerpo JSON, y responde
`{"removed": true}`, o `false` cuando no había tal entrada.

**Módulos WASM** sube un módulo con un nombre y lista los módulos, cada uno con un botón de eliminar; **Probar un
módulo** ejecuta uno contra una petición de ejemplo y opcionalmente da forma a una respuesta. Un módulo se convierte en
el matcher de cuerpo **Regla WASM** de la vista Mocks. Con `wasmEnabled` desactivado, su valor por defecto, la pestaña
dice cómo activarlo ([Reglas WASM](wasm-rules.md)).

**Descriptores gRPC** sube un conjunto de descriptores compilado (`protoc --include_imports --descriptor_set_out=<file>`)
y luego lista sus servicios y sus métodos. **Borrar todo** elimina todos los descriptores, y los mocks gRPC dejan de
coincidir hasta que se suben de nuevo los descriptores. Un enlace abre una pestaña directamente: `#/library?tab=wasm`.

### Clúster

Los nodos que comparten el estado de este servidor: **Este nodo**, el **Coordinador** y una tabla de los miembros con su
rol, con el local marcado. Un servidor solo dice **Servidor único**, y nombra el ajuste que comparte expectativas y logs
con otros nodos; con un backend de estado compartido, se muestran todos los miembros ([Persistir
expectativas](persisting-expectations.md)). La vista se actualiza cada cinco segundos.

![La vista Cluster, con los nodos que comparten el estado del servidor](../../../../site/src/assets/dashboard/es/cluster.png)

## Adónde ir después

| Para | Lee |
| --- | --- |
| hacer desde el código de pruebas lo que el panel hace a mano | [Crear expectativas](creating-expectations.md), [Verificación](verification.md) |
| entender una petición que no coincidió | [Diagnóstico de coincidencias](troubleshooting-matching.md) |
| poner el servidor delante de un servicio real y observar el tráfico | [Primeros pasos con el proxy](proxy.md), [Grabar y reproducir](record-and-replay.md) |
| limitar el panel a usuarios autorizados | [Autorización del plano de control](control-plane-auth.md) |
| elegir qué envía el panel sobre su propio uso | [Privacidad del panel](dashboard-privacy.md) |
