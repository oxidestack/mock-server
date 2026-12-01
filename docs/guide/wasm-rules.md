# WASM custom rules

How to match requests, and shape responses, with WebAssembly modules: logic too complex for the built-in matchers,
written in any language that compiles to WASM and run in a sandbox inside the server.

<!-- example-env: MOCKSERVER_WASM_ENABLED=true -->

## WASM custom body matchers

The server supports WebAssembly (WASM) modules as custom body matchers. You write the matching logic in any language
that compiles to WASM (Rust, C, Go, AssemblyScript and others) and upload the compiled module to the server at
runtime.

The real constraint behind "any language" is the module's shape: it must be a **standalone core-WASM** module with
**no WASI imports** (the server provides no host functions, so a module that imports WASI, or anything else, does not
instantiate and the match fails closed). It must export `match` (or `match_request`) and use a single linear memory.
In practice this means compiling for a freestanding, no-WASI target: for example Rust's `wasm32-unknown-unknown` (not
`wasm32-wasi`), or a TinyGo `-target=wasm-unknown` build.

The module runs in a WebAssembly interpreter inside the server ([wasmi](https://github.com/wasmi-labs/wasmi)), so no
native libraries or compilers are involved. It is sandboxed: it cannot reach the host's file system, its network or
the server's memory.

> [!NOTE]
> **Only in this server.** MockServer runs the module in chicory, a WebAssembly interpreter written in Java; this
> server runs it in wasmi. The module ABI, the limits and the fail-closed behaviour below are the same.

### Enabling WASM support

WASM body matching is off by default. Turn it on with:

```sh
# environment variable
MOCKSERVER_WASM_ENABLED=true

# system property, on the server's command line
-Dmockserver.wasmEnabled=true

# properties file
mockserver.wasmEnabled=true
```

### Writing a WASM matcher module

The module must export a function called `match` with this signature:

```text
;; WAT (WebAssembly Text Format)
(module
  (memory (export "memory") 1)
  (func $match (export "match") (param $ptr i32) (param $len i32) (result i32)
    ;; Read $len bytes from linear memory starting at $ptr
    ;; Return 1 for match, 0 for no match
    i32.const 1  ;; always matches (example)
  )
)
```

**Full runnable examples:** MockServer's repository has
[WASM custom-rule examples](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm) that
implement the *same* body matcher in both
[Rust](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/rust) and
[Go](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/go), with a prebuilt `.wasm`, the
WASM ABI contract and build instructions. They run on this server unchanged.

Before calling `match`, the server writes the HTTP request body (UTF-8) into the module's linear memory at offset 0.
`$ptr` is 0 and `$len` is the byte length of the body.

#### Rust example

```rust
#[no_mangle]
#[export_name = "match"]
pub extern "C" fn match_fn(ptr: *const u8, len: usize) -> i32 {
    let body = unsafe { std::slice::from_raw_parts(ptr, len) };
    let body_str = std::str::from_utf8(body).unwrap_or("");
    if body_str.contains("expected_value") { 1 } else { 0 }
}
```

> [!NOTE]
> When compiling Rust to WASM, export the function as `match` (you may need `#[export_name = "match"]`, since `match`
> is a Rust keyword).

### Matching on method, path, query parameters, headers and cookies (richer ABI)

The body-only `match` export sees only the request body. If you also need the request's **method**, **path**,
**query-string parameters**, **headers** or **cookies**, export a function called `match_request` instead. The server
prefers `match_request` when it is there and falls back to `match` otherwise, so body-only modules keep working.

Instead of the body, the server writes a UTF-8 **JSON envelope** into linear memory at offset 0 and calls
`match_request(0, len)`:

```json
{
  "version": 2,
  "method": "POST",
  "path": "/orders",
  "queryStringParameters": { "tenant": ["acme"] },
  "headers": { "X-Tenant": ["acme"], "Accept": ["application/json"] },
  "cookies": { "session": "abc123" },
  "body": "..."
}
```

Each query-parameter and header name maps to an array of values (so repeated parameters and multi-valued headers are
kept); each cookie name maps to its single value; `body` is the request body, or `null` when there is none. The
top-level `version` is the envelope's version (2).

The envelope is **versioned and backward compatible**: newer versions only *add* top-level fields. Version 2 added
`version`, `queryStringParameters` and `cookies` to the original `method`, `path`, `headers` and `body`. A module
written for an older version ignores the fields it does not know, so it keeps working.

#### Authoring SDK

To save you parsing that envelope by hand, MockServer's repository has a small, dependency-free Rust crate,
`mockserver-wasm-sdk`, with typed accessors (`req.method()`, `req.path()`, `req.query_param("tenant")`,
`req.header("X-Tenant")`, `req.cookie("session")`, `req.body()`, `req.version()`) and an `export_match_request!` macro
that wires up the ABI:

```rust
#![no_std]
use mockserver_wasm_sdk::{export_match_request, Request};

fn rule(req: &Request) -> bool {
    req.method() == "POST"
        && req.path() == "/orders"
        && req.query_param("tenant") == Some("acme")
        && req.cookie("session") == Some("abc123")
}

export_match_request!(rule);
```

`query_param` and `cookie` need envelope version 2; against an older server they return `None`, so the rule stays
backward compatible.

See the [SDK crate](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/sdk-rust) and the
sample modules (each with a prebuilt `.wasm`):
[method + path + header](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/rust-request)
and
[method + path + query parameter + cookie](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/rust-request-v2).

### Computing the response (response shaping)

A module can also **compute the response**, not only match the request. If it exports an optional `shape_response`
function, the server calls it *after* a match, passing the response the matched expectation would return, and applies
what the module returns: dynamic responses generated in WASM. A module without this export stays a pure matcher; a
module can export **both** `match_request` and `shape_response`, to match first and then shape.

The server writes a JSON **shape envelope** into linear memory and calls `shape_response(0, len)`. It nests the same
request envelope the matcher sees under `request`, and the response the expectation would return under `response`:

```json
{
  "version": 3,
  "request":  { "version": 2, "method": "POST", "path": "/shape", "headers": {}, "body": "{}" },
  "response": { "statusCode": 201, "headers": { "Content-Type": ["application/json"] }, "body": "{\"name\":\"acme\"}" }
}
```

The module returns a response, possibly partial, `{ "statusCode", "headers", "body" }`: a returned `statusCode`
replaces the status, each returned header is merged in (replacing a header of the same name, leaving the others), and a
returned `body` replaces the body. Anything left out is unchanged, and returning nothing leaves the response as it was.

The `mockserver-wasm-sdk` crate makes this easy with a `ShapeEnvelope` reader and a `ResponseBuilder`. This module
matches `POST /shape`, adds an `X-Shaped` header and rewrites the JSON body:

```rust
#![no_std]
use mockserver_wasm_sdk::{export_match_and_shape_response, write_parts, Request, ResponseBuilder, ShapeEnvelope};

fn matches(req: &Request) -> bool {
    req.method() == "POST" && req.path() == "/shape"
}

fn shape(env: &ShapeEnvelope, out: ResponseBuilder) -> i64 {
    let mut buf = [0u8; 1024];
    let original = env.response().body_unescaped(&mut buf).unwrap_or("{}");
    let name = Request::new(original.as_bytes()).field("name").unwrap_or("world");
    let mut greeting = [0u8; 256];
    let body = write_parts(&mut greeting, &["{\"greeting\":\"Hello, ", name, "!\",\"shaped\":true}"]);
    out.status(200).header("X-Shaped", "true").body(body).finish()
}

export_match_and_shape_response!(matches, shape);
```

Response shaping is **fail-safe**: if a module traps, returns invalid JSON, or returns more than 1 MiB, the server
keeps the original (unshaped) response and logs a warning once per module; a broken module never breaks the request.
See the
[response-shaping sample module](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/rust-shape-response).

### Uploading a WASM module

Upload a compiled module with the REST API. The module here, `my_matcher.wasm`, is the always-matching WAT module
above, compiled:

<!-- example-setup
printf 'AGFzbQEAAAABBwFgAn9/AX8DAgEABQMBAAEHEgIGbWVtb3J5AgAFbWF0Y2gAAAoGAQQAQQEL' | base64 -d > my_matcher.wasm
-->

```bash
# Upload a WASM module named "myMatcher"
curl -X PUT "http://localhost:1080/mockserver/wasm/modules?name=myMatcher" \
  --data-binary @my_matcher.wasm
```

The server answers `201` with `{"status":"loaded","moduleName":"myMatcher"}`.

### Using a WASM body matcher in an expectation

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/api/data",
    "body": {
      "type": "WASM",
      "moduleName": "myMatcher"
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "body": "matched by WASM rule"
  }
}
```

A request the module matches gets that response:

```bash
curl -X POST "http://localhost:1080/api/data" -d 'any body'
```

### Managing WASM modules

#### List loaded modules

```bash
curl http://localhost:1080/mockserver/wasm/modules
# Returns: [ "myMatcher" ]
```

#### Remove a module

```bash
curl -X DELETE "http://localhost:1080/mockserver/wasm/modules?name=myMatcher"
```

`PUT /mockserver/reset` also clears every WASM module.

#### Test a module against a sample request

To check what a module does before using it in an expectation, `POST` the module and a sample request to
`/mockserver/wasm/test`. This suits IDE integrations and quick local iteration: it runs the module against your sample
and says whether it matched, without storing the module or creating an expectation.

```sh nocheck
curl -X POST "http://localhost:1080/mockserver/wasm/test" \
  -H "Content-Type: application/json" \
  -d '{
        "module": "<base64-encoded .wasm>",
        "request": {
          "method": "POST",
          "path": "/orders",
          "queryStringParameters": { "tenant": ["acme"] },
          "headers": { "X-Tenant": ["acme"] },
          "cookies": { "session": "abc123" },
          "body": "{}"
        }
      }'
# Returns: {"matched":true}
```

With the module above, base64-encoded:

```bash
curl -X POST "http://localhost:1080/mockserver/wasm/test" \
  -H "Content-Type: application/json" \
  -d '{
        "module": "AGFzbQEAAAABBwFgAn9/AX8DAgEABQMBAAEHEgIGbWVtb3J5AgAFbWF0Y2gAAAoGAQQAQQEL",
        "request": { "method": "POST", "path": "/orders", "body": "{}" }
      }'
```

Give either `module` (the base64-encoded WASM bytes) or `moduleName` (a module already uploaded). The `request` is
optional and defaults to an empty, body-only request; in it, `queryStringParameters` and `headers` take an array of
values (or a single value) per name, and `cookies` a single value per name. As in live matching, this fails closed: an
invalid module returns `{"matched":false}`, not an error.

To also preview **response shaping**, include a candidate `response` (`{ "statusCode", "headers", "body" }`). The
result then carries a `shaped` field with the response the module would produce, or `null` when the module does not
shape:

```sh nocheck
curl -X POST "http://localhost:1080/mockserver/wasm/test" \
  -H "Content-Type: application/json" \
  -d '{
        "module": "<base64-encoded .wasm>",
        "request":  { "method": "POST", "path": "/shape" },
        "response": { "statusCode": 201, "headers": { "Content-Type": ["application/json"] }, "body": "{\"name\":\"acme\"}" }
      }'
# Returns: {"matched":true,"shaped":{"statusCode":200,"headers":{"X-Shaped":["true"]},"body":"{\"greeting\":\"Hello, acme!\",\"shaped\":true}"}}
```

The two `<base64-encoded .wasm>` examples need a module of your own in place of the placeholder.

### Configuration properties

| Property | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `mockserver.wasmEnabled` | `MOCKSERVER_WASM_ENABLED` | `false` | Turn WASM body matching on. Must be `true` to upload, list, delete or match with WASM modules. When `false`, the control-plane endpoints answer `403` and the matchers return no match. |
| `mockserver.wasmMaxMemoryPages` | `MOCKSERVER_WASM_MAX_MEMORY_PAGES` | `256` | The most WASM linear memory pages (64 KiB each). The default, 256, is 16 MiB. Enforced when the module is instantiated. |
| `mockserver.wasmExecutionTimeoutMillis` | `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS` | `5000` | The longest a single module call may run; [WASM configuration](#wasm-configuration) has the details. |

### Error handling

WASM matching **fails closed**. If anything goes wrong while matching (the module is not found, the WASM binary is
invalid, the module traps, the `match` export is missing), the matcher returns **no match** rather than an error, so a
broken module cannot disrupt other expectations.

### Security

- Modules run in the interpreter's sandbox: they cannot reach the host's file system, its network or the server's
  internals.
- Linear memory is capped at `wasmMaxMemoryPages` pages (default 256, 16 MiB) to prevent resource exhaustion; the limit
  is enforced when the module is instantiated.
- The feature is opt-in (off by default). When `wasmEnabled` is `false`, every WASM control-plane endpoint (upload,
  list, delete, test) answers **403 Forbidden** with `WASM support is disabled; set wasmEnabled=true to enable`, and
  WASM body matchers always return **no match**.
- Every WASM control-plane endpoint is subject to the server's
  [control plane authentication](control-plane-auth.md#control-plane-authentication).

## WASM configuration

Each property can be set as a system property (`-Dmockserver.<name>=...` on the server's command line), an
environment variable, or in the properties file ([Configuration](configuration.md)).

### Enable WASM body matching

Turn WASM body matching on or off. When on, users can upload WebAssembly modules as custom body matchers. Modules run
in an interpreter inside the server and are sandboxed from the host.

- Type: `boolean`, default `false`
- Java code: `ConfigurationProperties.wasmEnabled(boolean enable)`
- System property: `-Dmockserver.wasmEnabled=...`
- Environment variable: `MOCKSERVER_WASM_ENABLED=...`
- Property file: `mockserver.wasmEnabled=...`
- Example: `-Dmockserver.wasmEnabled="true"`

### WASM maximum memory pages

The most WASM linear memory pages allowed per module. Each page is 64 KiB, so the default of 256 pages allows up to
16 MiB of linear memory per module. Raise it if your modules process large request bodies.

- Type: `int`, default `256`
- Java code: `ConfigurationProperties.wasmMaxMemoryPages(int pages)`
- System property: `-Dmockserver.wasmMaxMemoryPages=...`
- Environment variable: `MOCKSERVER_WASM_MAX_MEMORY_PAGES=...`
- Property file: `mockserver.wasmMaxMemoryPages=...`
- Example: `-Dmockserver.wasmMaxMemoryPages="512"`

### WASM execution timeout

The longest, in milliseconds, a single module call may run before it is stopped. WASM rules run while the server
matches a request, so a module with an infinite loop would otherwise hold that request indefinitely and could
eventually stop the server serving requests at all.

A module that exceeds the limit is stopped and treated as *not* matching, so a runaway rule fails safe rather than
blocking. The default of `5000` (5 seconds) is far longer than any normal rule needs. Set it to `0` to remove the
limit.

- Type: `long`, default `5000`
- Java code: `ConfigurationProperties.wasmExecutionTimeoutMillis(long timeoutMillis)`
- System property: `-Dmockserver.wasmExecutionTimeoutMillis=...`
- Environment variable: `MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS=...`
- Property file: `mockserver.wasmExecutionTimeoutMillis=...`
- Example: `-Dmockserver.wasmExecutionTimeoutMillis="1000"`

---

*Derived from MockServer's documentation, [WASM Custom Rules](https://www.mock-server.com/mock_server/wasm_rules.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
