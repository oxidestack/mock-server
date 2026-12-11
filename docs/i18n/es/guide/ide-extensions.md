# Extensiones de IDE

<!-- languages:begin -->
[English](../../../guide/ide-extensions.md) · [Русский](../../ru/guide/ide-extensions.md) · [中文](../../zh/guide/ide-extensions.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/ide-extensions.md: a06bbd9172ae -->

Dos extensiones de editor permiten trabajar con un servidor en ejecución sin salir del IDE: una para VS Code y los editores basados en él, otra para IntelliJ IDEA y los demás IDE de JetBrains. Validan los archivos de expectativas (expectations) mientras escribes, los envían al servidor, muestran el panel de control en un panel y convierten el tráfico registrado en archivos de expectativas. Hablan con el servidor por su API REST, así que funcionan con este servidor en cuanto se las apunta a él.

| IDE | Extensión | Dónde obtenerla |
| --- | --- | --- |
| VS Code 1.80 o posterior, y Cursor, Theia, Gitpod y otros editores de Open VSX | `mockserver.mockserver` | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mockserver.mockserver), [Open VSX](https://open-vsx.org/extension/mockserver/mockserver) |
| IntelliJ IDEA y otros IDE de JetBrains con IntelliJ Platform 2024.3 (compilación 243) o posterior | `com.mock-server.mockserver` | JetBrains Marketplace, en el IDE: **Settings > Plugins > Marketplace** |

```mermaid
flowchart LR
    accTitle: Las extensiones de IDE controlan un mock-server en ejecución por su API REST
    F["inventory.mockserver.json en el editor"] -->|cargar| E[Extensión de IDE]
    E -->|PUT /mockserver/expectation| M[mock-server en el puerto 1080]
    M -->|expectativas registradas| E
    E -->|guardar| R["recorded.mockserver.json"]
    M -->|/mockserver/dashboard| P[Panel de control en el IDE]
```

## Apunta la extensión a este servidor

Ambas extensiones pueden arrancar un servidor por ti, y por defecto arrancan uno que no es este: su comando Docker ejecuta otra imagen y su comando sin Docker descarga un paquete Java. Elige en su lugar una de dos maneras:

- **Deja que la extensión ejecute esta imagen.** Establece su ajuste **Docker image** en `quay.io/oxidestack/mock-server:9.2.1` y usa su comando *Start (Docker)*. Docker debe estar instalado.
- **Arranca el servidor tú mismo** ([Ejecutar el servidor](../../../guide/running.md)), con la imagen o el binario, y establece el **Port** de la extensión en el puerto en el que escucha, `1080` por defecto. Los demás comandos de la extensión actúan entonces sobre él.

El comando *Start (binary, no Docker)* de cualquiera de las dos extensiones no sirve aquí: no existe un paquete de este servidor que pueda descargar, y no puede arrancar un binario que hayas compilado o descargado.

El panel de control necesita un servidor con el panel integrado: la imagen y los binarios publicados lo tienen; un binario compilado desde el código fuente sin `make dashboard` responde `404` en `/mockserver/dashboard` ([Panel de control](dashboard.md)).

## Escribe expectativas con autocompletado y comprobaciones

Nombra un archivo de expectativas `*.mockserver.json` o `*.mockserver.jsonc`, por ejemplo `inventory.mockserver.json`. Ambas extensiones validan esos archivos con el esquema de expectativas que incluyen: los campos se autocompletan mientras escribes, un campo que el esquema no permite se subraya con el motivo, y al pasar el ratón sobre un campo se muestra qué hace. El esquema describe el mismo JSON de expectativas que lee este servidor ([Referencia de la API](api.md)).

En VS Code, tres fragmentos (snippets) se expanden en cualquier archivo `.json` o `.jsonc`: escribe el prefijo y pulsa `Tab`.

| Prefijo | Inserta |
| --- | --- |
| `mockserver-expectation` | una expectativa que responde con una respuesta |
| `mockserver-forward` | una expectativa que reenvía la petición |
| `mockserver-verify` | una verificación |

Un archivo para el servicio de inventario, listo para cargar:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}
```

*Load Expectations Into Running Server* (también un botón CodeLens sobre el archivo en VS Code) lo envía al servidor, como lo haría `PUT /mockserver/expectation`. *Verify Declared Requests Were Received* comprueba que el servidor recibió las peticiones que comparan las expectativas del archivo, y *Delete Expectations From Running Server* las elimina de nuevo.

## Convierte el tráfico registrado en expectativas

Con el servidor actuando de proxy hacia un servicio real ([Grabar y reproducir](../../../guide/record-and-replay.md)), *Save Recorded Expectations* recupera lo que registró y lo guarda como un archivo `*.mockserver.json`, o como código Java para pegar en una prueba. Estas son las peticiones que envía:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=json"
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

*Generate Expectations From OpenAPI Spec* crea expectativas a partir de un archivo de especificación y las carga en un solo paso ([OpenAPI y WSDL](../../../guide/openapi.md)).

## Reinicia el servidor entre ejecuciones

*Reset* (en VS Code, *Reset (Clear Expectations & Logs)*) borra todas las expectativas y todas las peticiones registradas, con la misma petición que:

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
```

## VS Code

Instala la extensión desde la vista de Extensiones (busca su nombre, `mockserver.mockserver`), o desde un terminal:

```sh
code --install-extension mockserver.mockserver
```

Su panel lateral en la Activity Bar agrupa todos los comandos; un elemento de la barra de estado muestra si el servidor responde y abre un menú con los comandos habituales. Cada comando está también en la paleta de comandos (Command Palette), bajo el nombre de la extensión:

| Comando | Qué hace |
| --- | --- |
| *Start (Docker)*, *Stop* | ejecuta y detiene la imagen configurada en el puerto configurado |
| *Start (binary, no Docker)*, *Stop (binary)* | arrancan y detienen un paquete Java descargado, no este servidor |
| *Open Dashboard*, *Open Dashboard in Browser* | el [panel de control](dashboard.md), acoplado en el panel inferior o en tu navegador |
| *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server* | actúan sobre las expectativas del archivo `*.mockserver.json` abierto |
| *Diff Expectations Against Live Server* | compara el archivo abierto con las expectativas que tiene el servidor |
| *Save Recorded Expectations (JSON or Java)* | guarda lo que el servidor registró al hacer de proxy |
| *Generate Expectations From OpenAPI Spec* | crea y carga expectativas a partir de una especificación |
| *Send Test Request* | envía la petición descrita en el archivo `*.mockserver-request.json` abierto y muestra la respuesta |
| *View Request Log* | muestra el registro del servidor en un panel de salida |
| *Show Drift Report*, *Show Drift as Diagnostics* | la [deriva](../../../guide/drift-detection.md) entre las expectativas y el servicio real, como informe o como marcas en el archivo |
| *Find Requests by Trace*, *View Trace in Backend (Jaeger/Tempo)* | las peticiones que llevan un ID de traza, y esa traza en tu backend de trazas |
| *Reset (Clear Expectations & Logs)* | `PUT /mockserver/reset` |
| *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* | [reglas WASM](../../../guide/wasm-rules.md) en el servidor |
| *Open Debugger (Breakpoints)*, *Add Breakpoint Matcher*, *Clear All Breakpoints* | [puntos de interrupción interactivos](interactive-breakpoints.md) |
| *Show Chaos Experiment Status*, *Stop Chaos Experiment* | un [experimento de caos](chaos-testing.md) en ejecución |
| *Run OpenAPI Contract Test* | una [prueba de contrato](contract-testing.md) contra una especificación |
| *Show Agent-Run Call Graph* | las llamadas que un agente de IA hizo a través del servidor ([Inspección del tráfico de IA](ai-traffic-inspection.md)) |

Ajustes, en **Settings > Extensions**:

| Ajuste | Por defecto | Qué hace |
| --- | --- | --- |
| `mockserver.dockerImage` | vacío: la imagen por defecto de la propia extensión | la imagen que ejecuta *Start (Docker)*; establécelo en `quay.io/oxidestack/mock-server:9.2.1` |
| `mockserver.containerName` | `mockserver-vscode` | el nombre del contenedor que arranca |
| `mockserver.port` | `1080` | el puerto del host del servidor: el que arranca, o el que arrancaste tú |
| `mockserver.traceUrlTemplate` | vacío | la URL de un backend de trazas con `{traceId}`, como `http://localhost:16686/trace/{traceId}` |
| `mockserver.binaryPath`, `mockserver.binaryVersion` | vacío | el paquete Java de *Start (binary, no Docker)*; no se usa con este servidor |

## IDE de JetBrains

Instala el plugin desde **Settings > Plugins > Marketplace** y reinicia el IDE. Su ventana de herramientas en el panel inferior muestra si el servidor responde, tiene un campo **Port** y un botón para cada acción; las mismas acciones están en **Tools** de la barra de menús.

| Grupo | Acciones |
| --- | --- |
| Servidor | *Start (Docker)*; *Start (binary, no Docker)* y *Stop (binary)*, que arrancan un paquete Java, no este servidor; *Reset* |
| Panel de control | *Open Dashboard* en el navegador, o *in IDE* como ventana de herramientas |
| Acciones del editor | *Load Expectations Into Running Server*, *Verify Declared Requests Were Received*, *Delete Expectations From Running Server*, *Save Recorded Expectations* (JSON o Java), *Generate Expectations From OpenAPI Spec*, *Send Test Request*, *Show Drift Report*, *Find Requests by Trace*, *View Trace in Backend* |
| WASM | *Upload WASM Module*, *List WASM Modules*, *Test WASM Rule* |
| Avanzado | *Run Contract Test*, *Chaos Experiment* |

Ajustes, en **Settings > Tools**: **Docker image** (establécelo en `quay.io/oxidestack/mock-server:9.2.1`), **Container name**, **Port** (`1080`, también editable en la ventana de herramientas) y la **Binary bundle path** del paquete Java, que este servidor no usa.
