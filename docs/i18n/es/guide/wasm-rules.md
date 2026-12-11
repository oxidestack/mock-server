# Reglas WASM

<!-- languages:begin -->
[English](../../../guide/wasm-rules.md) · [Русский](../../ru/guide/wasm-rules.md) · [中文](../../zh/guide/wasm-rules.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/wasm-rules.md: a46061aebd70 -->

Una regla WASM es un módulo de WebAssembly que subes a mock-server y nombras en un matcher de peticiones. El servidor lo
ejecuta con cada petición que ve el matcher, y el módulo decide si la petición coincide; también puede cambiar la
respuesta con la que contesta la expectativa. Úsala cuando la condición sea código y no un patrón: una suma sobre las
líneas de un pedido, una suma de verificación, una regla compartida con el servicio que estás simulando. Escríbela en
cualquier lenguaje que compile a un módulo WebAssembly independiente, como Rust o TinyGo.

<!-- example-env: MOCKSERVER_WASM_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: Una regla WASM decide si una petición de pedido coincide
    participant T as Tu prueba
    participant M as mock-server
    participant W as módulo gift-wrap
    participant C as Código bajo prueba
    T->>M: PUT /mockserver/wasm/modules?name=gift-wrap
    T->>M: PUT /mockserver/expectation, cuerpo de tipo WASM
    C->>M: POST /orders
    M->>W: match(0, longitud del cuerpo)
    W-->>M: 1
    M-->>C: 201 Created
```

Los ejemplos de esta página simulan un servicio de pedidos. Los pedidos que piden envoltorio de regalo,
`"giftWrap":true` en el cuerpo, reciben una respuesta propia; una regla WASM los reconoce.

## Activar las reglas WASM

Las reglas WASM están desactivadas por defecto. Arranca el servidor con `wasmEnabled` en `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_WASM_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

Con el binario, define la misma variable de entorno o pasa `-Dmockserver.wasmEnabled=true`. Mientras esté desactivado,
cada punto final de `/mockserver/wasm/` responde `403 Forbidden` con
`WASM support is disabled; set wasmEnabled=true to enable`, y un matcher WASM no coincide con nada.

## Escribir un matcher

La regla más pequeña exporta una función `match` que recibe un puntero y una longitud y devuelve un `i32`. Antes de
llamarla, el servidor escribe el cuerpo de la petición, en UTF-8, en el desplazamiento `0` de la memoria del módulo, y
pasa `0` y la longitud del cuerpo. Un resultado distinto de cero significa que la petición coincide.

Este crate de Rust es la regla gift-wrap:

```rust
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const GIFT_WRAP: &[u8] = b"\"giftWrap\":true";

/// Se llama con el cuerpo de la petición en `ptr`; 1 significa que la petición coincide.
#[export_name = "match"]
pub extern "C" fn matches(ptr: i32, len: i32) -> i32 {
    if len <= 0 {
        return 0;
    }
    let body = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    body.windows(GIFT_WRAP.len()).any(|w| w == GIFT_WRAP) as i32
}
```

`match` es una palabra clave de Rust, de ahí `#[export_name = "match"]`. Compílalo como `cdylib` para el destino
`wasm32-unknown-unknown`, con `panic = "abort"` en el perfil release:

```toml
[lib]
crate-type = ["cdylib"]

[profile.release]
opt-level = "s"
lto = true
panic = "abort"
strip = true
```

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/gift_wrap.wasm .
```

Lo que debe ser un módulo, sea cual sea el lenguaje:

- un módulo WebAssembly básico (core), con una memoria lineal exportada como `memory`;
- **sin importaciones**. El servidor no da a un módulo ninguna función del host, WASI incluido, así que un módulo que
  importe algo no puede instanciarse. Compila para un destino independiente (freestanding): `wasm32-unknown-unknown` en
  Rust (no un destino WASI), `-target=wasm-unknown` en TinyGo.

El repositorio `mock-server/mockserver-monorepo` tiene más reglas en
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm), en Rust y en Go, cada
una con su `.wasm` ya compilado; se ejecutan en este servidor sin cambios.

## Subirlo y usarlo

Sube el módulo con un nombre. El cuerpo de la petición son los bytes del módulo:

<!-- example-setup
printf 'AGFzbQEAAAABBwFgAn9/AX8DAgEABQMBABAGCQF/AUGAgMAACwcSAgZtZW1vcnkCAAVtYXRjaAAACl0BWwACQCABQQ9IDQAgAUEBaiEBA0ACQCAAKQAAQqLOpbPG7pW54QCFIABBB2opAABC4eCJ0cPO3LrlAIWEUEUNAEEBDwsgAEEBaiEAIAFBf2oiAUEPSw0ACwtBAAs=' | base64 -d > gift_wrap.wasm
printf 'AGFzbQEAAAABDQJgAn9/AX9gAn9/AX4DAwIAAQUDAQARBgkBfwFBgIDAAAsHIwMGbWVtb3J5AgAFbWF0Y2gAAA5zaGFwZV9yZXNwb25zZQABCm0CWwACQCABQQ9IDQAgAUEBaiEBA0ACQCAAKQAAQqLOpbPG7pW54QCFIABBB2opAABC4eCJ0cPO3LrlAIWEUEUNAEEBDwsgAEEBaiEAIAFBf2oiAUEPSw0ACwtBAAsPAEGAgMCAAK1CIIZCN4QLC0ABAEGAgMAACzd7InN0YXR1c0NvZGUiOjIwMiwiaGVhZGVycyI6eyJYLUdpZnQtV3JhcCI6WyJyaWJib24iXX19' | base64 -d > gift_wrap_shape.wasm
-->

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap" --data-binary @gift_wrap.wasm
```

```text
{"status":"loaded","moduleName":"gift-wrap"}
```

Subir con un nombre ya usado sustituye ese módulo. Los bytes no se comprueban al subirlos: un archivo que no es un
módulo se guarda y luego nunca coincide.

Después nombra el módulo en un matcher de cuerpo, `"type": "WASM"`. Los demás campos del matcher siguen aplicándose,
así que esta expectativa responde a `POST /orders` con un pedido envuelto para regalo:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.WasmBody.wasmBody;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/orders")
            .withBody(wasmBody("gift-wrap"))
    )
    .respond(
        response()
            .withStatusCode(201)
            .withBody("{\"id\": \"o-17\", \"wrapping\": \"queued\"}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'POST',
    path: '/orders',
    body: { type: 'WASM', moduleName: 'gift-wrap' },
  },
  httpResponse: {
    statusCode: 201,
    body: JSON.stringify({ id: 'o-17', wrapping: 'queued' }),
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, WasmBody

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="POST", path="/orders", body=WasmBody(module_name="gift-wrap"))
).respond(
    HttpResponse(status_code=201, body='{"id": "o-17", "wrapping": "queued"}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "WASM", "moduleName": "gift-wrap" }
  },
  "httpResponse": {
    "statusCode": 201,
    "body": "{\"id\": \"o-17\", \"wrapping\": \"queued\"}"
  }
}'
```

<!-- /tabs -->

Un pedido con envoltorio de regalo coincide; uno sin él no, y sin otra expectativa recibe `404`:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":true}'
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":false}'
```

## Probar un módulo antes de usarlo

`POST /mockserver/wasm/test` ejecuta un módulo con una petición de ejemplo y dice si coincidió, sin guardar el módulo ni
crear una expectativa. Da `module`, los bytes del módulo en base64, o `moduleName`, un módulo ya subido:

```bash
curl -s -X POST http://localhost:1080/mockserver/wasm/test -d "{
  \"module\": \"$(base64 < gift_wrap.wasm | tr -d '\n')\",
  \"request\": { \"method\": \"POST\", \"path\": \"/orders\", \"body\": \"{\\\"giftWrap\\\":true}\" }
}"
```

```text
{"matched":true}
```

`request` admite `method`, `path`, `body`, `headers` y `queryStringParameters` (un array de valores, o un valor, por
nombre) y `cookies` (un valor por nombre); si se omite, la petición está vacía. Un módulo que no puede ejecutarse
responde `{"matched":false}`, como haría al emparejar. Un `moduleName` que no está subido responde `404`, y una petición
sin ninguno de los dos campos, `400`.

## Coincidir con algo más que el cuerpo

Un módulo que exporta `match_request` en lugar de `match` ve la petición entera. El servidor prefiere `match_request`
cuando un módulo tiene ambas. Escribe un **sobre de petición** JSON en el desplazamiento `0` y llama a
`match_request(0, length)`:

```json
{
  "version": 2,
  "method": "POST",
  "path": "/orders",
  "queryStringParameters": { "store": ["berlin"] },
  "headers": { "X-Tenant": ["acme"], "Content-Type": ["application/json"] },
  "cookies": { "session": "c1f3" },
  "body": "{\"sku\": \"42\", \"giftWrap\":true}"
}
```

Los parámetros de consulta y las cabeceras asocian cada nombre a una lista de valores; una cookie, a un valor; `body` es
`null` cuando la petición no tiene cuerpo. El sobre solo gana campos: una `version` posterior añade campos de nivel
superior y conserva estos, de modo que un módulo que ignora los campos que no conoce sigue funcionando.

El crate `mockserver-wasm-sdk` del mismo directorio
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/sdk-rust) lee el sobre
por ti, sin dependencias y sin `std`. `Request` tiene `method()`, `path()`, `header(name)` (en cualquier caso),
`query_param(name)`, `cookie(name)`, `body()`, `field(name)` (un campo JSON de nivel superior del cuerpo) y `version()`,
y `export_match_request!` exporta la función. Una regla que envuelve para regalo solo para un inquilino:

```rust
#![no_std]
use mockserver_wasm_sdk::{export_match_request, Request};

fn rule(req: &Request) -> bool {
    req.method() == "POST"
        && req.path() == "/orders"
        && req.header("X-Tenant") == Some("acme")
        && req.body().is_some_and(|b| b.contains("\"giftWrap\":true"))
}

export_match_request!(rule);
```

`query_param` y `cookie` leen campos añadidos en la versión 2 del sobre; con un sobre que no los tiene devuelven `None`.

## Cambiar la respuesta

Un módulo que además exporta `shape_response` puede cambiar la respuesta de la expectativa con la que coincidió. Tras una
coincidencia, el servidor escribe un **sobre de modelado**, el sobre de la petición y la respuesta que enviaría la
expectativa, y llama a `shape_response(0, length)`:

```json
{
  "version": 3,
  "request": { "version": 2, "method": "POST", "path": "/orders", "body": "{\"giftWrap\":true}" },
  "response": { "statusCode": 201, "headers": {}, "body": "{\"id\": \"o-17\", \"wrapping\": \"queued\"}" }
}
```

La función devuelve un `i64`: la dirección de un objeto JSON de su memoria en los 32 bits altos, su longitud en los 32
bits bajos, o `0` para dejar la respuesta como está. El objeto contiene los cambios: un `statusCode` sustituye el
estado, cada cabecera de `headers` sustituye la cabecera de ese nombre y deja las demás, un `body` sustituye el cuerpo.
Un campo que se omite no cambia.

Esta versión del módulo gift-wrap responde `202`, añade una cabecera y conserva el cuerpo:

```rust
static SHAPED: &[u8] = br#"{"statusCode":202,"headers":{"X-Gift-Wrap":["ribbon"]}}"#;

#[export_name = "shape_response"]
pub extern "C" fn shape_response(_ptr: i32, _len: i32) -> i64 {
    ((SHAPED.as_ptr() as i64) << 32) | SHAPED.len() as i64
}
```

Súbela con el mismo nombre y el mismo pedido recibe ahora la respuesta modelada:

```bash status=201
curl -i -X PUT "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap" --data-binary @gift_wrap_shape.wasm
```

```bash status=202
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":true}'
```

```text
HTTP/1.1 202 Accepted
X-Gift-Wrap: ribbon
connection: keep-alive
content-length: 33

{"id":"o-17","wrapping":"queued"}
```

El modelado se aplica a una acción `httpResponse` cuyo matcher tiene como cuerpo el módulo. El SDK tiene
`ShapeEnvelope` para leer el sobre, `ResponseBuilder` para escribir los cambios y
`export_match_and_shape_response!` para exportar ambas funciones.

Para previsualizar el modelado, da también un `response` a `/mockserver/wasm/test`; la respuesta añade `shaped`, los
cambios que devuelve el módulo, o `null` cuando no modela:

```bash
curl -s -X POST http://localhost:1080/mockserver/wasm/test -d '{
  "moduleName": "gift-wrap",
  "request": { "body": "{\"giftWrap\":true}" },
  "response": { "statusCode": 201, "body": "{\"id\": \"o-17\"}" }
}'
```

```text
{"matched":true,"shaped":{"statusCode":202,"headers":{"X-Gift-Wrap":["ribbon"]},"body":null}}
```

## Gestionar módulos

Lista los módulos subidos:

```bash
curl -s http://localhost:1080/mockserver/wasm/modules
```

```text
[ "gift-wrap" ]
```

Quita uno; un nombre que no está subido responde `404`:

```bash
curl -i -X DELETE "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap"
```

`PUT /mockserver/reset` quita todos los módulos junto con las expectativas. El [panel](dashboard.md) tiene una página
que sube, lista y quita módulos.

## Cuando un módulo falla

Una regla WASM **falla cerrada** (fails closed). Un módulo que no está subido, no puede instanciarse, no tiene `match` ni
`match_request`, entra en pánico (trap) o se queda sin tiempo no coincide, y el servidor pasa a la siguiente expectativa;
un módulo roto nunca responde a una petición por accidente.

El modelado **falla seguro** (fails safe). Un módulo que entra en pánico, devuelve algo que no es un objeto JSON, una
dirección fuera de su memoria o más de 1 MiB deja la respuesta tal como la tenía la expectativa, y el servidor registra
una advertencia, una vez por módulo.

Cada llamada tiene un límite de tiempo, `wasmExecutionTimeoutMillis`, de 5 segundos por defecto, contado desde la
instanciación del módulo hasta el final de la llamada. Una llamada que lo supera se detiene y cuenta como no coincidencia,
de modo que una regla atascada en un bucle no puede retener al servidor. `0` quita el límite.

## Entorno aislado

Cada llamada se ejecuta en una instancia nueva, en un intérprete dentro del servidor, wasmi. Un módulo no tiene
importaciones, así que no alcanza nada fuera de su propia memoria: ni el sistema de archivos, ni la red, ni el estado del
servidor. Su memoria está limitada a `wasmMaxMemoryPages` páginas de 64 KiB, 16 MiB por defecto; un módulo que pide más
no se instancia.

Los puntos finales de `/mockserver/wasm/` forman parte del plano de control: con la
[autenticación del plano de control](control-plane-auth.md) activada, subir, listar, quitar y probar módulos requiere
credenciales. Cualquiera que pueda subir un módulo puede ejecutar código en el entorno aislado en cada petición que vean
sus expectativas, así que mantén `wasmEnabled` desactivado donde clientes no confiables lleguen al plano de control.

## Referencia

| Propiedad | Valor por defecto | Qué establece |
| --- | --- | --- |
| `wasmEnabled` | `false` | si se pueden subir módulos y emparejar con ellos |
| `wasmMaxMemoryPages` | `256` (16 MiB) | el máximo de páginas de memoria de 64 KiB que puede usar un módulo |
| `wasmExecutionTimeoutMillis` | `5000` | el límite de tiempo de una llamada, en milisegundos; `0` para ninguno |

Cada una es también una variable de entorno (`MOCKSERVER_WASM_ENABLED`, `MOCKSERVER_WASM_MAX_MEMORY_PAGES`,
`MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`), una propiedad del sistema y una línea del archivo de propiedades
([Configuración](configuration.md)).

| Punto final | Qué hace | Responde |
| --- | --- | --- |
| `PUT /mockserver/wasm/modules?name=<name>` | sube el cuerpo como el módulo `<name>` | `201`, `{"status":"loaded","moduleName":"<name>"}`; `400` sin `name` |
| `GET /mockserver/wasm/modules` | lista los nombres de los módulos | `200`, un array JSON |
| `DELETE /mockserver/wasm/modules?name=<name>` | quita un módulo | `200`; `404` cuando no existe |
| `POST /mockserver/wasm/test` | ejecuta un módulo con una petición de ejemplo | `200`, `{"matched":…}` y `shaped` cuando se dio un `response` |

| Exportación | Se llama con | Devuelve |
| --- | --- | --- |
| `match(ptr, len) -> i32` | el cuerpo de la petición | distinto de cero para coincidir |
| `match_request(ptr, len) -> i32` | el sobre de la petición; preferida sobre `match` | distinto de cero para coincidir |
| `shape_response(ptr, len) -> i64` | el sobre de modelado, tras una coincidencia | dirección y longitud de los cambios, o `0` |
