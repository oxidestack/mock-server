# Actualización

<!-- languages:begin -->
[English](../../../guide/upgrading.md) · [Русский](../../ru/guide/upgrading.md) · [中文](../../zh/guide/upgrading.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/upgrading.md: bdd32db03c1a -->

Esta página lleva un despliegue de mock-server de la versión que ejecuta a una más reciente. Tiene una sección por
versión, la más nueva primero, que dice qué le pide esa versión; los pasos que son iguales en toda actualización van
antes. Pasar un proyecto del servidor Java a este es [Migrar desde MockServer](migrating.md).

```mermaid
flowchart TD
    accTitle: Actualizar a través de varias versiones
    A[Averigüe la versión que ejecuta] --> B[Lea la sección de cada versión más nueva, de la más antigua a la más reciente]
    B --> C[Haga cada cambio de Action required]
    C --> D[Sustituya la imagen o el binario por la versión más reciente, en un solo paso]
    D --> E{¿Las primeras peticiones y la comprobación de salud van bien?}
    E -->|sí| F[Hecho]
    E -->|no| G[Vuelva a poner la versión anterior]
```

## Cómo leer las secciones

Aplique las secciones de cada versión más nueva que la suya, empezando por la más antigua: pasar de 9.2.0 a una versión
posterior requiere la sección de cada versión intermedia y luego la de la versión que instala. Instale solo la más
reciente: una versión nunca necesita que se instale antes una anterior. Cada sección tiene tres listas:

- **Action required** (acción necesaria): un cambio que hay que hacer antes de la actualización o junto con ella;
- **Deprecated** (obsoleto): algo que aún funciona y dejará de funcionar en una versión posterior;
- **Removed** (eliminado): algo que ya no funciona.

Una versión sin nada en una lista lo dice. Todo lo demás que cambió una versión está en el
[registro de cambios](https://github.com/oxidestack/mock-server/blob/main/CHANGELOG.md). Solo las versiones tienen
secciones: una versión candidata (`-rc.N`) se describe en su versión de GitHub, y lo que cambia aparece aquí bajo la
versión que la publica. El selector de versión de la parte superior de este sitio cambia a la documentación de la
versión que ejecuta.

## Cómo actualizar

El servidor guarda las expectativas y las peticiones grabadas en memoria y no escribe archivos salvo que configure
persistencia o grabación. Por tanto, una actualización sustituye el contenedor o el binario y nada más, y una
reversión es el mismo paso con la versión que tenía. No hay JVM que actualizar con ella. Las expectativas que no se
vuelven a cargar al arrancar, desde un archivo inicializador o desde sus pruebas, desaparecen tras el reinicio; los
archivos inicializadores se leen como los lee 9.2.0.

1. Haga los cambios de **Action required** de cada sección más nueva que su versión en su configuración, variables de
   entorno, valores del chart y pruebas.
2. Sustituya el servidor:
   - **`docker run` o Docker Compose**: cambie la etiqueta de la imagen, `quay.io/oxidestack/mock-server:<version>`, y
     vuelva a iniciarla (`docker compose up -d`).
   - **Helm**: actualice el release al chart de la nueva versión, que instala la imagen de la misma versión:
     `helm upgrade mock-server oci://quay.io/oxidestack/charts/mock-server --version <version>`, con su archivo de
     valores ([Helm y Kubernetes](kubernetes.md)).
   - **Testcontainers**: cambie la etiqueta en el nombre de imagen que sus pruebas dan al módulo
     ([Testcontainers](testcontainers.md)).
   - **El binario**: descargue el archivo de la nueva versión y verifíquelo ([Instalación](installation.md)), y luego
     sustituya el ejecutable; con el launcher de Java, apunte `mockServer.binary` o `MOCK_SERVER_BINARY` a él.
3. Vigile los primeros minutos: la comprobación de salud, los códigos de estado de las primeras peticiones y, si las
   recoge, las métricas en `/mockserver/metrics`. Para revertir, repita el paso 2 con la versión anterior.

Ejecute su conjunto de pruebas contra la nueva versión antes de que atienda a nadie más.

## Actualizar a 9.4.1

### Action required

- **`initializationJsonPath` e `initializationOpenAPIPath` ahora se definen solo al arrancar.** Un
  `PUT /mockserver/configuration` que aporte otro valor para cualquiera de las dos se acepta, pero no lo cambia: el
  servidor registra un aviso y `GET /mockserver/configuration` sigue devolviendo el valor con el que arrancó. Defina
  ambas como propiedades o variables de entorno al arrancar el servidor. Si una prueba o un script las apuntaba a otros
  archivos con el servidor en marcha, cargue esas expectativas con `PUT /mockserver/expectation` o, para una
  especificación OpenAPI, con `PUT /mockserver/openapi`.

### Deprecated

Nothing.

### Removed

Nothing.

## Actualizar a 9.4.0

### Action required

- **`customJsonUnitMatchersClass` ahora se define solo al arrancar.** Un `PUT /mockserver/configuration` que aporte otro
  valor se ignora con un aviso, y `GET /mockserver/configuration` devuelve el valor en vigor. Defínalo como propiedad o
  variable de entorno al arrancar el servidor. El servidor no carga clases Java, así que el ajuste sigue sin hacer nada.

### Deprecated

Nothing.

### Removed

Nothing.

## Actualizar a 9.3.0

### Action required

- **Peticiones con proxy que parecen llamadas a la API.** Una petición que un cliente del proxy envía a través del
  servidor a otro host, en forma absoluta (`PUT http://upstream/mockserver/clear`) o dentro de un túnel `CONNECT` o SOCKS
  (`PUT /clear`), se compara con las expectativas y se reenvía, aunque su ruta sea una de las de la propia API del
  servidor; antes la atendía el plano de control. Un cliente que gestionaba el servidor a través del proxy con el
  nombre de otro host debe dirigirse al propio servidor: a su dirección, a un puerto en el que escucha o a loopback. Una
  petición que otro servidor reenvió como proxy (`x-forwarded-by: MockServer_…`) ya no la atiende ningún plano de
  control: recibe `404` en una ruta del plano de control. La cabecera `x-forwarded-by` ya no aparece en las
  expectativas grabadas
  ([Depurar el tráfico con proxy](debugging-proxied-traffic.md#llamadas-que-parecen-la-api-del-propio-servidor)).

- **Las credenciales del proxy cubren todos sus protocolos.** Con `proxyAuthenticationUsername` y
  `proxyAuthenticationPassword` definidos, un cliente SOCKS5 debe autenticarse con ese usuario y esa contraseña, un
  cliente SOCKS4 se rechaza (SOCKS4 no tiene contraseña) y un `CONNECT-UDP` de HTTP/3 necesita la cabecera
  `Proxy-Authorization`. Configure el cliente con las credenciales, o no las defina para un proxy abierto.
- **Ajustes que ahora solo se leen al arrancar.** `velocityDisallowClassLoading`, `javascriptAllowedClasses`,
  `javascriptDisallowedClasses` y los almacenes TLS de AsyncAPI para Kafka y MQTT (`asyncKafkaSsl*`,
  `asyncMqttSsl*`) solo se leen al arrancar. Un `PUT /mockserver/configuration` con otro valor se ignora con un
  aviso, y una petición AsyncAPI que nombra un almacén de claves o de confianza se rechaza. Defínalos como propiedades
  o variables de entorno al arrancar el servidor.

### Deprecated

Nothing.

### Removed

- `http1PipeliningInOrder`: las peticiones HTTP/1.1 en pipeline ahora siempre se responden en el orden de llegada.
  Una configuración que aún la define arranca, con un aviso.

## Actualizar a 9.2.0

La primera versión de mock-server. Sirve la API REST, el plano de datos y la configuración de la versión 9.2.0 por la
que está numerada, incluida la cabecera de respuesta `version`, de modo que los clientes de la versión 9.2.0
funcionan sin cambios; cada diferencia conocida es una fila de [`docs/divergences.md`](../../../divergences.md). Un
despliegue que pasa de la imagen Java hace los cambios siguientes; [Migrar desde MockServer](migrating.md) tiene todo
el proceso.

### Action required

- **Plantillas JavaScript.** Una plantilla de respuesta o de reenvío `JAVASCRIPT` falla: el servidor no tiene motor
  JavaScript, y ninguna variante de imagen lo añade. Reescriba esas plantillas en Velocity o Mustache
  ([Plantillas de respuesta](response-templates.md)).
- **Clases Java.** Los callbacks de clase (`httpResponseClassCallback`, `httpForwardClassCallback`), una
  `initializationClass` y las extensiones del servidor no se cargan desde jars en `/libs` o `/extensions`: el servidor
  nombra en una advertencia cada jar que encuentra allí y lo ignora. Un callback o un inicializador es un
  [plugin de callback](../../../callback-plugins.md), nativo o WASM, indicado en `MOCKSERVER_CALLBACK_PLUGINS`;
  escríbalo antes de actualizar un despliegue que lo necesite.
- **Ajustes de JVM.** `JAVA_TOOL_OPTIONS`, `JAVA_OPTS`, `MOCKSERVER_JAVA_OPTS`, el número de hilos de los pools y las
  propiedades `javascript*` no tienen efecto, y el servidor nombra los que encuentra en una sola línea `WARN` al
  arrancar. Mueva cualquier `-Dmockserver.<name>=<value>` de esas variables a `MOCKSERVER_<NAME>` o al archivo de
  propiedades; `mock-server migrate` hace esta reescritura. La memoria queda acotada por el límite del contenedor y por
  `maxExpectations` y `maxLogEntries`, con unos 4,6 KiB de memoria residente por cada entrada de registro que se
  conserva ([Operaciones](operations.md)).
- **Métricas.** `/mockserver/metrics` sirve las series estándar `process_*` y `mock_server_native_build_info` en lugar
  de las series `jvm_gc_*`, `jvm_memory_*` y `jvm_threads_*`; las series `mock_server_*` de peticiones y de caos no
  cambian. Cambie cualquier panel o alerta que lea una serie `jvm_*`.

### Deprecated

Nada.

### Removed

- **Variantes de imagen.** Se publica una imagen por versión, para amd64 y arm64; no hay variantes `graaljs`,
  `snapshot`, `root`, `root-snapshot`, `local`, `aot` ni `clustered`. La agrupación en clúster y HTTP/3 están en la
  única imagen.
- **Paquetes WAR.** `mockserver-war` y `mockserver-proxy-war` no tienen equivalente: ejecute el contenedor junto al
  contenedor de servlets ([Ejecutar el servidor](running.md)).
- **Analítica del panel.** `MOCKSERVER_DASHBOARD_ANALYTICS_ENDPOINT` y `MOCKSERVER_DASHBOARD_ANALYTICS_KEY` están vacías
  en la imagen, así que el panel no envía analítica salvo que defina ambas ([Privacidad del panel](dashboard-privacy.md)).
- **El formato del registro de consola.** Las líneas de consola son propias del servidor: una marca de tiempo UTC, el
  nivel, el origen y el puerto, y luego el mensaje. Se conserva la línea que lee una espera de Testcontainers,
  `started on port: 1080`, y el registro de eventos (`retrieve?type=LOGS`, `LOG_ENTRIES`, el panel) no cambia; un
  pipeline que analice las demás líneas de consola necesita patrones nuevos ([Operaciones](operations.md)).
