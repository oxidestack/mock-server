# Ampliar el servidor

<!-- languages:begin -->
[English](../../../guide/extensions.md) · [Русский](../../ru/guide/extensions.md) · [中文](../../zh/guide/extensions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/extensions.md: 498a310fd0da -->

Algunas configuraciones de prueba necesitan un comportamiento que ninguna expectativa describe: código que calcula una
respuesta, reglas aplicadas a todo el tráfico, operaciones propias. Esta página enumera lo que mock-server carga para
ampliarse y qué usar para cada tipo de extensión que un servidor basado en la JVM tomaría como una clase Java en su
classpath. mock-server no ejecuta Java, así que no carga ninguna clase Java.

```mermaid
flowchart TD
    accTitle: Lo que mock-server carga para ampliarse
    S[mock-server arranca] --> P[callbackPlugins: archivos .wasm, .so, .dylib, .dll]
    S --> I[initializationJsonPath, initializationClass de un plugin]
    S --> X{¿extensions nombra una clase?}
    X -->|sí| F[el arranque falla: no se encuentra la clase]
    X -->|no| R[el servidor funciona]
    R --> W[reglas WASM, subidas en tiempo de ejecución]
```

## Qué carga el servidor

| Para | Carga | Página |
| --- | --- | --- |
| calcular en código una respuesta, o la petición que se reenvía | un **plugin de callback**: un módulo WASM o una biblioteca nativa que exporta clases de callback, nombrado en `callbackPlugins` | [Plugins de callback](../../../callback-plugins.md) |
| decidir en código si una petición coincide, o cambiar una respuesta coincidente | una **regla WASM**, subida por la API REST | [Reglas WASM](wasm-rules.md) |
| crear expectativas cuando arranca el servidor | un archivo JSON, una especificación OpenAPI o una clase inicializadora exportada por un plugin de callback | [Inicializar expectativas](initializing-expectations.md) |

Los plugins se leen una sola vez, cuando arranca el servidor: `callbackPlugins` (`MOCKSERVER_CALLBACK_PLUGINS`) enumera
archivos y directorios, separados por `:`. La imagen lo establece en `/libs:/extensions`, así que se carga un plugin
montado en cualquiera de los dos directorios. La imagen es estática y no puede cargar plugins nativos (`.so`, `.dylib`,
`.dll`); los plugins WASM funcionan en ella, y el binario carga ambos.

## Qué pasa con las extensiones Java

Una configuración que nombra extensiones Java se trata así:

- **`extensions`** enumera clases de extensión. Un nombre se busca entre las extensiones que exportan los plugins de
  callback; ningún plugin exporta ninguna, así que el primer nombre detiene el arranque y el proceso termina con
  estado `1`:

  ```text
  org.mockserver.extension.ExtensionException: extension class com.example.AuditExtension could not be loaded, check it is on the classpath: java.lang.ClassNotFoundException: com.example.AuditExtension
  ```

  Elimina la propiedad y sustituye la extensión como indican las secciones siguientes.
- **`extensionScanning`** busca extensiones entre las que exportan los plugins, no encuentra ninguna y el servidor
  arranca como lo haría sin ella.
- **Un JAR** en un directorio de plugins, `/extensions` entre ellos, se nombra en stderr y se omite:

  ```text
  ignoring Java archive /extensions/audit.jar: mock-server does not load Java classes; callback plugins are .wasm, .so, .dylib or .dll files (docs/callback-plugins.md)
  ```

- Las propiedades que ajustan las extensiones (`extensionStartTimeoutMillis`, `extensionAdminMaxInFlight`,
  `extensionAdminTimeoutMillis`, `extensionHelperMaxInFlight`, `extensionHelperTimeoutMillis`,
  `extensionDataPlaneMaxInFlight`, `extensionDataPlaneTimeoutMillis`, `extensionListenerQueueSize`,
  `extensionListenerMaxBytes`) se aceptan y no cambian nada.

[Divergencias](../../../divergences.md) tiene la fila «Where extension classes come from».

## Sustituir una extensión

Cada tipo de extensión Java y lo que hace su trabajo en este servidor.

### Sembrar expectativas

Una extensión que crea expectativas al arrancar pasa a ser un inicializador: un archivo JSON de expectativas
(`initializationJsonPath`, que también admite patrones glob y puede vigilarse en busca de cambios), una especificación
OpenAPI (`initializationOpenAPIPath`) o una clase inicializadora que exporta un plugin de callback, nombrada en
`initializationClass`. [Inicializar expectativas](initializing-expectations.md) describe cada una.

### Servir rutas propias del plano de control

No hay rutas propias bajo `/mockserver/extensions/`. Una petición a una ruta así es una petición ordinaria, comparada con
las expectativas como cualquier otra. Para una operación que tus pruebas llaman, como recargar datos de prueba, crea una
expectativa en una ruta propia que responda con un [callback](../../../callback-plugins.md), o guarda los datos en el
[almacén de datos CRUD](crud-data-store.md), que tiene sus propios endpoints REST.

### Escuchar lo que hace el servidor

Para seguir las peticiones que el servidor responde y las expectativas que añade y elimina:

- recupera las peticiones registradas, los pares petición-respuesta o el registro mientras se ejecuta una prueba
  ([Verificación](verification.md), [Referencia de la API](api.md));
- exporta métricas a Prometheus y trazas a un colector de OpenTelemetry ([Observabilidad](observability.md));
- envía un webhook desde la propia expectativa, después de que responda
  ([Acciones antes y después](before-and-after-actions.md));
- observa el [panel](dashboard.md).

### Ayudantes de plantilla

Las plantillas de respuesta y de reenvío no tienen ayudantes `ext.<name>`. Usa los ayudantes integrados en los motores
de plantillas ([Plantillas de respuesta](response-templates.md)) o, para una lógica que no pueden expresar, una clase de
callback de un [plugin de callback](../../../callback-plugins.md) en lugar de la plantilla.

### Filtrar cada petición y transformar cada respuesta

No hay ningún gancho por el que pase cada petición o respuesta. Para las tareas habituales de uno:

| Tarea | En este servidor |
| --- | --- |
| rechazar peticiones sin credenciales en cada endpoint simulado | `dataPlaneAuthenticationRequired` ([Configuración](configuration.md)) |
| añadir una cabecera a cada respuesta | `defaultResponseHeaders` ([Configuración](configuration.md)) |
| decidir en código a qué peticiones responde una expectativa | una [regla WASM](wasm-rules.md) en el comparador de la expectativa |
| cambiar una respuesta | `shape_response` en una [regla WASM](wasm-rules.md), una [plantilla de respuesta](response-templates.md) o un callback de reenvío para las respuestas reenviadas |
