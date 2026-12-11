# WASM rules

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/wasm-rules.md) · [中文](../i18n/zh/guide/wasm-rules.md) · [Español](../i18n/es/guide/wasm-rules.md)
<!-- languages:end -->

A WASM rule is a WebAssembly module you upload to mock-server and name in a request matcher. The server runs it
against each request the matcher sees, and the module decides whether the request matches; it can also change the
response the expectation answers with. Use one when the condition is code rather than a pattern: a sum over the items
of an order, a checksum, a rule shared with the service you are mocking. Write it in any language that compiles to a
standalone WebAssembly module, such as Rust or TinyGo.

<!-- example-env: MOCKSERVER_WASM_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: A WASM rule decides whether an order request matches
    participant T as Your test
    participant M as mock-server
    participant W as gift-wrap module
    participant C as Code under test
    T->>M: PUT /mockserver/wasm/modules?name=gift-wrap
    T->>M: PUT /mockserver/expectation, body type WASM
    C->>M: POST /orders
    M->>W: match(0, body length)
    W-->>M: 1
    M-->>C: 201 Created
```

The examples on this page mock an order service. Orders that ask for gift wrapping, `"giftWrap":true` in the body, get
an answer of their own; a WASM rule recognises them.

## Turn WASM rules on

WASM rules are off by default. Start the server with `wasmEnabled` set to `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_WASM_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

With the binary, set the same environment variable, or pass `-Dmockserver.wasmEnabled=true`. While it is off, every
`/mockserver/wasm/` endpoint answers `403 Forbidden` with `WASM support is disabled; set wasmEnabled=true to enable`,
and a WASM matcher matches nothing.

## Write a matcher

The smallest rule exports a function `match` that takes a pointer and a length and returns an `i32`. Before calling it,
the server writes the request body, as UTF-8, at offset `0` of the module's memory, and passes `0` and the body's
length. A non-zero result means the request matches.

This Rust crate is the gift-wrap rule:

```rust
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const GIFT_WRAP: &[u8] = b"\"giftWrap\":true";

/// Called with the request body at `ptr`; 1 means the request matches.
#[export_name = "match"]
pub extern "C" fn matches(ptr: i32, len: i32) -> i32 {
    if len <= 0 {
        return 0;
    }
    let body = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    body.windows(GIFT_WRAP.len()).any(|w| w == GIFT_WRAP) as i32
}
```

`match` is a Rust keyword, hence `#[export_name = "match"]`. Build it as a `cdylib` for the `wasm32-unknown-unknown`
target, with `panic = "abort"` in the release profile:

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

What a module must be, whatever the language:

- a core WebAssembly module, with one linear memory exported as `memory`;
- **no imports**. The server gives a module no host functions, WASI included, so a module that imports anything cannot
  be instantiated. Build for a freestanding target: Rust's `wasm32-unknown-unknown` (not a WASI target), TinyGo's
  `-target=wasm-unknown`.

The `mock-server/mockserver-monorepo` repository has more rules under
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm), in Rust and Go, each
with a prebuilt `.wasm`; they run on this server unchanged.

## Upload it and use it

Upload the module under a name. The body of the request is the module's bytes:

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

Uploading under a name that is taken replaces that module. The bytes are not checked on upload: a file that is not a
module is stored, and then never matches.

Then name the module in a body matcher, `"type": "WASM"`. The matcher's other fields still apply, so this expectation
answers `POST /orders` with a gift-wrapped order:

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

An order with gift wrapping matches; one without does not, and with no other expectation gets `404`:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":true}'
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":false}'
```

## Try a module before you use it

`POST /mockserver/wasm/test` runs a module against a sample request and says whether it matched, without storing the
module or creating an expectation. Give either `module`, the module's bytes in base64, or `moduleName`, a module
already uploaded:

```bash
curl -s -X POST http://localhost:1080/mockserver/wasm/test -d "{
  \"module\": \"$(base64 < gift_wrap.wasm | tr -d '\n')\",
  \"request\": { \"method\": \"POST\", \"path\": \"/orders\", \"body\": \"{\\\"giftWrap\\\":true}\" }
}"
```

```text
{"matched":true}
```

`request` takes `method`, `path`, `body`, `headers` and `queryStringParameters` (an array of values, or one value,
per name) and `cookies` (one value per name); left out, the request is empty. A module that cannot run answers
`{"matched":false}`, as it would when matching. A `moduleName` that is not uploaded answers `404`, and a request with
neither field `400`.

## Match on more than the body

A module that exports `match_request` instead of `match` sees the whole request. The server prefers `match_request`
when a module has both. It writes a JSON **request envelope** at offset `0` and calls `match_request(0, length)`:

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

Query parameters and headers map each name to a list of values; a cookie maps to one value; `body` is `null` when the
request has none. The envelope only gains fields: a later `version` adds top-level fields and keeps these, so a module
that ignores fields it does not know keeps working.

The `mockserver-wasm-sdk` crate in the same
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/sdk-rust) directory reads
the envelope for you, with no dependencies and no `std`. `Request` has `method()`, `path()`, `header(name)` (any case),
`query_param(name)`, `cookie(name)`, `body()`, `field(name)` (a top-level JSON field of the body) and `version()`, and
`export_match_request!` exports the function. A rule that gift-wraps only for one tenant:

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

`query_param` and `cookie` read fields added in envelope version 2; on an envelope without them they return `None`.

## Change the response

A module that also exports `shape_response` can change the response of the expectation it matched for. After a match,
the server writes a **shape envelope**, the request envelope and the response the expectation would send, and calls
`shape_response(0, length)`:

```json
{
  "version": 3,
  "request": { "version": 2, "method": "POST", "path": "/orders", "body": "{\"giftWrap\":true}" },
  "response": { "statusCode": 201, "headers": {}, "body": "{\"id\": \"o-17\", \"wrapping\": \"queued\"}" }
}
```

The function returns an `i64`: the address of a JSON object in its memory in the high 32 bits, its length in the low
32 bits, or `0` to leave the response alone. The object holds the changes: a `statusCode` replaces the status, each
header in `headers` replaces the header of that name and leaves the others, a `body` replaces the body. A field left
out is unchanged.

This version of the gift-wrap module answers `202` and adds a header, and keeps the body:

```rust
static SHAPED: &[u8] = br#"{"statusCode":202,"headers":{"X-Gift-Wrap":["ribbon"]}}"#;

#[export_name = "shape_response"]
pub extern "C" fn shape_response(_ptr: i32, _len: i32) -> i64 {
    ((SHAPED.as_ptr() as i64) << 32) | SHAPED.len() as i64
}
```

Upload it under the same name, and the same order now gets the shaped response:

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

Shaping applies to an `httpResponse` action whose matcher's body is the module. The SDK has `ShapeEnvelope` to read the
envelope, `ResponseBuilder` to write the changes, and `export_match_and_shape_response!` to export both functions.

To preview shaping, give `/mockserver/wasm/test` a `response` too; the answer adds `shaped`, the changes the module
returns, or `null` when it does not shape:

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

## Manage modules

List the uploaded modules:

```bash
curl -s http://localhost:1080/mockserver/wasm/modules
```

```text
[ "gift-wrap" ]
```

Remove one; a name that is not uploaded answers `404`:

```bash
curl -i -X DELETE "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap"
```

`PUT /mockserver/reset` removes every module along with the expectations. The [dashboard](dashboard.md) has a page
that uploads, lists and removes modules.

## When a module fails

A WASM rule **fails closed**. A module that is not uploaded, cannot be instantiated, has no `match` or `match_request`,
traps, or runs out of time does not match, and the server goes on to the next expectation; a broken module never
answers a request by accident.

Shaping **fails safe**. A module that traps, returns something that is not a JSON object, an address outside its
memory or more than 1 MiB leaves the response as the expectation had it, and the server logs a warning, once per
module.

Each call has a time limit, `wasmExecutionTimeoutMillis`, 5 seconds by default, counted from instantiating the module
to the end of the call. A call that runs past it is stopped and counts as no match, so a rule stuck in a loop cannot
hold up the server. `0` removes the limit.

## Sandbox

Each call runs in a fresh instance in an interpreter inside the server, wasmi. A module has no imports, so it reaches
nothing outside its own memory: not the file system, not the network, not the server's state. Its memory is limited to
`wasmMaxMemoryPages` pages of 64 KiB, 16 MiB by default; a module that asks for more is not instantiated.

The `/mockserver/wasm/` endpoints are part of the control plane: with
[control plane authentication](control-plane-auth.md) on, uploading, listing, removing and testing modules need
credentials. Anyone who can upload a module can run code in the sandbox on every request its expectations see, so keep
`wasmEnabled` off where untrusted clients reach the control plane.

## Reference

| Property | Default | What it sets |
| --- | --- | --- |
| `wasmEnabled` | `false` | whether modules can be uploaded and matched |
| `wasmMaxMemoryPages` | `256` (16 MiB) | the most 64 KiB memory pages a module may use |
| `wasmExecutionTimeoutMillis` | `5000` | the time limit of one call, in milliseconds; `0` for none |

Each is also an environment variable (`MOCKSERVER_WASM_ENABLED`, `MOCKSERVER_WASM_MAX_MEMORY_PAGES`,
`MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`), a system property and a line of the properties file
([Configuration](configuration.md)).

| Endpoint | Does | Answers |
| --- | --- | --- |
| `PUT /mockserver/wasm/modules?name=<name>` | uploads the body as module `<name>` | `201`, `{"status":"loaded","moduleName":"<name>"}`; `400` without `name` |
| `GET /mockserver/wasm/modules` | lists the module names | `200`, a JSON array |
| `DELETE /mockserver/wasm/modules?name=<name>` | removes a module | `200`; `404` when there is none |
| `POST /mockserver/wasm/test` | runs a module against a sample request | `200`, `{"matched":…}` and `shaped` when a `response` was given |

| Export | Called with | Returns |
| --- | --- | --- |
| `match(ptr, len) -> i32` | the request body | non-zero to match |
| `match_request(ptr, len) -> i32` | the request envelope; preferred over `match` | non-zero to match |
| `shape_response(ptr, len) -> i64` | the shape envelope, after a match | address and length of the changes, or `0` |
