# Inicializar expectativas

<!-- languages:begin -->
[English](../../../guide/initializing-expectations.md) · [Русский](../../ru/guide/initializing-expectations.md) · [中文](../../zh/guide/initializing-expectations.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/initializing-expectations.md: 9c0306a5007c -->

En lugar de enviar expectativas (expectations) cuando el servidor ya está en marcha, puedes darle archivos que cargue al arrancar: archivos JSON de expectativas, especificaciones OpenAPI, o ambos. El servidor queda entonces listo para responder desde su primera petición, lo que conviene a un servidor arrancado con Docker Compose o Kubernetes para toda una suite de pruebas, y a un entorno simulado mantenido para pruebas manuales. Con el vigilante de archivos activado, editar un archivo cambia las expectativas mientras el servidor se ejecuta.

```mermaid
flowchart TD
    accTitle: Qué carga mock-server al arrancar
    S[El servidor arranca] --> J[Cargar cada archivo que coincide con initializationJsonPath]
    J --> O[Cargar cada especificación que coincide con initializationOpenAPIPath]
    O --> R[GET /mockserver/ready responde 200]
    R --> W{¿watchInitializationJson?}
    W -->|true| P[Sondear los archivos, aplicar cada cambio]
```

## Cargar expectativas desde un archivo JSON

Escribe las expectativas en un array JSON, exactamente como las enviarías a `PUT /mockserver/expectation`. Este archivo, `expectations/inventory.json`, simula el servicio de inventario de [Primeros pasos](../../../guide/getting-started.md):

```json
[
  {
    "id": "inventory-42",
    "httpRequest": { "method": "GET", "path": "/inventory/42" },
    "httpResponse": {
      "statusCode": 200,
      "headers": { "Content-Type": ["application/json"] },
      "body": "{\"sku\": \"42\", \"inStock\": 3}"
    }
  },
  {
    "id": "inventory-7",
    "httpRequest": { "method": "GET", "path": "/inventory/7" },
    "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"7\", \"inStock\": 0}" }
  }
]
```

Nómbralo en `initializationJsonPath` cuando el servidor arranque. Con la imagen, monta el directorio y establece la variable de entorno:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH=/config/inventory.json \
  quay.io/oxidestack/mock-server:9.2.1
```

Con el binario, pásalo como propiedad:

```sh
mock-server run -p 1080 -Dmockserver.initializationJsonPath=expectations/inventory.json
```

La primera petición se responde desde el archivo (la comprobación de ejemplos de la página no puede ejecutar esto: necesita el servidor arrancado con el archivo):

```sh nocheck
curl -s http://localhost:1080/inventory/42
```

Una ruta es absoluta, o relativa al directorio en el que se ejecuta el servidor; el servidor también la busca en las raíces de su class path ([Configuración](configuration.md)). Un archivo contiene lo que acepta `PUT /mockserver/expectation`: todas las acciones, acciones previas y posteriores, pasos, escenarios, plantillas. Los callbacks de objeto (`httpResponseObjectCallback`, `httpForwardObjectCallback`) se cargan, pero no hacen nada sin un cliente conectado que los reciba.

### Cargar muchos archivos

`initializationJsonPath` es un glob, así que un solo ajuste carga todo un árbol de directorios. `expectations/**/*.json` carga por igual `expectations/inventory.json` y `expectations/orders/payments.json`:

| Patrón | Coincide con |
| --- | --- |
| `*` | cualquier carácter dentro del nombre de un directorio |
| `**` | cualquier carácter a través de directorios, incluso ninguno |
| `?` | exactamente un carácter |
| `[abc]`, `[a-z]`, `[!a-c]` | un carácter de un conjunto, de un rango, o que no esté en él; `*`, `?` y `\` son ellos mismos dentro de los corchetes, y `-` es él mismo si va primero entre corchetes |
| `{json,yaml}` | cualquiera de los patrones separados por comas; los grupos no se anidan |
| `\*` | un carácter especial como tal; `\\` es una barra invertida |

### Recibir ayuda de tu editor

JSON Schema Store asocia los nombres de archivo `mockserverInitialization.json`, `*mockserver*Initialization.json` y `mockserver*.json` a un esquema del formato de expectativas, de modo que VS Code, IntelliJ y otros editores que lo usan completan campos y señalan errores en esos archivos mientras escribes. Los esquemas con los que valida el propio servidor están en este repositorio, en `spec/mockserver/schema/` (`expectations.json` para un archivo).

### Qué ocurre con una expectativa incorrecta

El servidor carga lo que puede y te cuenta el resto en su registro:

- Una expectativa que no supera la validación, como un `statusCode` de `2000`, se omite con un `WARN` que nombra su posición y ruta; el resto del archivo se carga.
- Un archivo que no existe, o que no es JSON, se omite con un `WARN`.
- Cada archivo que se carga se [analiza con el linter](../../../guide/troubleshooting-matching.md): un `WARN` enumera las expectativas que nunca podrán coincidir, como una ruta sin su `/` inicial o una tapada por una expectativa anterior. Se cargan sin cambios.
- Dos expectativas con el mismo `id`, en un archivo o en varios, dejan la última en el lugar de la primera, como hace `PUT /mockserver/expectation`. El registro y `mockserver lint` lo notifican como `DUPLICATE_ID`.

Cuando un servidor cargado a medias es peor que ninguno, como en CI, establece `failOnInitializationError=true`: cualquier expectativa o archivo omitido detiene el servidor, que termina con estado `1`.

`GET /mockserver/ready` responde `503` hasta que los archivos están cargados y `200` después, de modo que una sonda de disponibilidad o la espera de una prueba no empiecen demasiado pronto.

## Cargar expectativas desde una especificación OpenAPI

`initializationOpenAPIPath` nombra especificaciones OpenAPI v3, en YAML o JSON, también como glob. El servidor crea una expectativa por operación, que responde con el ejemplo de la operación, o con uno generado a partir de su esquema. Con una especificación del servicio de pedidos, `specs/orders.yaml`, que define `GET /orders/{orderId}` con un ejemplo (un segundo servidor, que la comprobación de ejemplos no arranca):

```sh nocheck
mock-server run -p 1080 -Dmockserver.initializationOpenAPIPath=specs/orders.yaml
curl -s http://localhost:1080/orders/1001
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

Ambos ajustes pueden usarse a la vez: primero se cargan los archivos JSON y luego las especificaciones. [OpenAPI](../../../guide/openapi.md) explica cómo las operaciones se convierten en expectativas y cómo elegir la respuesta.

## Recargar los archivos cuando cambian

Con `watchInitializationJson=true`, el servidor sondea los archivos cada `watchInitializationJsonPollPeriodMillis` (por defecto `5000`) y aplica lo que cambió:

```sh
docker run --rm -p 1080:1080 \
  -v "$PWD/expectations:/config" \
  -e MOCKSERVER_INITIALIZATION_JSON_PATH='/config/**/*.json' \
  -e MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
  quay.io/oxidestack/mock-server:9.2.1
```

- Una expectativa que sigue en el archivo, encontrada por su `id`, se actualiza en el sitio.
- Una que salió del archivo se elimina; una nueva en el archivo se añade.
- Las expectativas creadas mediante la API se dejan intactas.
- Una expectativa nueva ocupa su lugar en el orden del archivo. Reordenar las existentes no cambia el orden en que comparan: para eso dales una `priority`.

Da a cada expectativa de un archivo vigilado un `id`, para que una edición la actualice en lugar de reemplazarla. Las especificaciones nombradas por `initializationOpenAPIPath` también se vigilan.

## Inicializar desde código

`initializationClass` nombra un inicializador al que llamar al arrancar: devuelve las expectativas que cargar. El servidor no carga clases Java, así que el nombre debe ser uno que un [plugin de callbacks](../../../callback-plugins.md) exporte con `CallbackClass::new().with_initializer(...)`; para cualquier otro nombre, el servidor registra un `WARN` y arranca sin él.

```rust
use mock_server_callback_sdk::{CallbackClass, CallbackError, ExpectationInitializer, Value, json};

struct Inventory;

impl ExpectationInitializer for Inventory {
    fn initialize_expectations(&self) -> Result<Value, CallbackError> {
        Ok(json!([
            {"httpRequest": {"path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}
        ]))
    }
}

fn classes() -> Vec<(String, CallbackClass)> {
    vec![("com.example.InventoryInitializer".into(), CallbackClass::new().with_initializer(Inventory))]
}

mock_server_callback_sdk::export_callback_classes!(classes());
```

No hay un plugin de Maven para arrancar este servidor y, por tanto, tampoco una clase inicializadora de Maven: arranca la imagen o el binario antes de las pruebas ([Ejecutar el servidor](../../../guide/running.md)), con un inicializador JSON, o envía las expectativas desde las pruebas.

## Conservar las expectativas entre reinicios

Cargar es la mitad de un viaje de ida y vuelta: con `persistExpectations=true`, el servidor escribe sus expectativas en `persistedExpectationsPath` cada vez que cambian. Apunta ambos ajustes al mismo archivo y las expectativas creadas mediante la API sobreviven a un reinicio ([Persistir expectativas](../../../guide/persisting-expectations.md)).

Cuando ese archivo es también el que se carga al arrancar, una expectativa suya que no se pudo cargar se perdería en el primer guardado. Por eso, antes de ese guardado el servidor copia el archivo, una sola vez, a `<file>.invalid-entries-<timestamp>.bak` a su lado, y registra un `WARN` que nombra la copia. Si no se puede escribir la copia, el servidor no guarda sobre el archivo.

El tráfico grabado puede conservarse del mismo modo: `persistRecordedExpectations` escribe las expectativas grabadas durante el proxy en `persistedRecordedExpectationsPath`, un archivo que puedes cargar más tarde con `initializationJsonPath`, y `persistRecordedRequestsToDisk` añade cada intercambio a `persistedRecordedRequestsPath` como NDJSON.

## Compartir expectativas entre servidores

Varios servidores pueden compartir un mismo conjunto de expectativas:

- **Un clúster.** Con `stateBackend=infinispan` y `clusterEnabled=true`, los nodos de un mismo `clusterName` replican expectativas, estados de escenario y contadores de coincidencias a medida que cambian; cada nodo conserva sus propias peticiones registradas salvo que `clusterVerifyFanIn` esté activado. La función de clúster está integrada en el binario y en cada imagen.
- **Un archivo compartido.** Los nodos que vigilan y persisten el mismo archivo en un volumen compartido (NFS, EFS, Azure Files) recogen los cambios de los demás en el siguiente sondeo:

```sh
MOCKSERVER_INITIALIZATION_JSON_PATH=/shared/expectations.json \
MOCKSERVER_WATCH_INITIALIZATION_JSON=true \
MOCKSERVER_PERSIST_EXPECTATIONS=true \
MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/shared/expectations.json \
mock-server run -p 1080
```

[Despliegue centralizado](centralised-deployment.md) cubre ambos, con ejemplos de Compose y Helm.

## Referencia

| Propiedad | Por defecto | Significado |
| --- | --- | --- |
| `initializationJsonPath` | ninguno | archivos JSON de expectativas que cargar al arrancar, un glob |
| `initializationOpenAPIPath` | ninguno | especificaciones OpenAPI que cargar al arrancar, un glob |
| `initializationClass` | ninguno | un inicializador que exporta un plugin de callbacks |
| `watchInitializationJson` | `false` | recargar los archivos JSON y OpenAPI cuando cambian |
| `watchInitializationJsonPollPeriodMillis` | `5000` | con qué frecuencia se leen los archivos vigilados; por debajo de `1` cuenta como `1` |
| `failOnInitializationError` | `false` | detener el servidor cuando un archivo o una expectativa no se puede cargar |
| `persistExpectations` | `false` | escribir las expectativas en un archivo en cada cambio |
| `persistedExpectationsPath` | `persistedExpectations.json` | dónde |
| `persistRecordedExpectations` | `false` | escribir las expectativas grabadas durante el proxy |
| `persistedRecordedExpectationsPath` | `persistedRecordedExpectations.json` | dónde |
| `persistRecordedRequestsToDisk` | `false` | añadir cada intercambio grabado como NDJSON |
| `persistedRecordedRequestsPath` | `recordedRequests.ndjson` | dónde |

Cada una se establece como propiedad del sistema (`-Dmockserver.initializationJsonPath=...`), variable de entorno (`MOCKSERVER_INITIALIZATION_JSON_PATH`) o en un archivo de propiedades ([Configuración](configuration.md)). Las rutas de persistencia se leen solo al arrancar: `PUT /mockserver/configuration` no puede cambiar dónde escribe el servidor.

## Adónde ir después

| Para | Lee |
| --- | --- |
| escribir las expectativas en los archivos | [Crear expectativas](creating-expectations.md) |
| crear expectativas a partir de archivos HAR, Postman, Pact o WireMock | [Importar expectativas](importing-expectations.md) |
| conservar las expectativas hechas mediante la API | [Persistir expectativas](../../../guide/persisting-expectations.md) |
| averiguar por qué una expectativa cargada no coincide | [Solucionar problemas de comparación](../../../guide/troubleshooting-matching.md) |
