# WASM 规则

<!-- languages:begin -->
[English](../../../guide/wasm-rules.md) · [Русский](../../ru/guide/wasm-rules.md) · **中文** · [Español](../../es/guide/wasm-rules.md)
<!-- languages:end -->
<!-- translation of docs/guide/wasm-rules.md: a46061aebd70 -->

WASM 规则是一个 WebAssembly 模块：你把它上传到 mock-server，并在请求匹配器中引用它的名称。服务器对匹配器看到的每个请求运行该模块，由模块决定请求是否匹配；它还可以修改期望所返回的响应。
当条件需要用代码而不是模式来表达时就使用它：对订单中各项求和、校验和，或与你所模拟的服务共用的某条规则。可以用任何能编译成独立 WebAssembly 模块的语言来编写，例如 Rust 或 TinyGo。

<!-- example-env: MOCKSERVER_WASM_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: WASM 规则决定订单请求是否匹配
    participant T as 你的测试
    participant M as mock-server
    participant W as gift-wrap 模块
    participant C as 被测代码
    T->>M: PUT /mockserver/wasm/modules?name=gift-wrap
    T->>M: PUT /mockserver/expectation，请求体类型 WASM
    C->>M: POST /orders
    M->>W: match(0, 请求体长度)
    W-->>M: 1
    M-->>C: 201 Created
```

本页的示例模拟一个订单服务。要求礼品包装的订单（请求体中有 `"giftWrap":true`）会得到专门的应答；由 WASM 规则来识别它们。

## 启用 WASM 规则

WASM 规则默认关闭。启动服务器时把 `wasmEnabled` 设为 `true`：

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_WASM_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

使用二进制文件时，设置同一个环境变量，或传入 `-Dmockserver.wasmEnabled=true`。关闭期间，每个 `/mockserver/wasm/` 端点都返回 `403 Forbidden`，附带
`WASM support is disabled; set wasmEnabled=true to enable`，而 WASM 匹配器什么都匹配不到。

## 编写匹配器

最小的规则导出一个函数 `match`，它接收一个指针和一个长度，返回一个 `i32`。调用它之前，服务器会把请求体以 UTF-8 写入模块内存的偏移 `0` 处，并传入 `0` 和请求体的长度。返回非零值表示请求匹配。

下面这个 Rust crate 就是 gift-wrap 规则：

```rust
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const GIFT_WRAP: &[u8] = b"\"giftWrap\":true";

/// 以 `ptr` 处的请求体调用；返回 1 表示请求匹配。
#[export_name = "match"]
pub extern "C" fn matches(ptr: i32, len: i32) -> i32 {
    if len <= 0 {
        return 0;
    }
    let body = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    body.windows(GIFT_WRAP.len()).any(|w| w == GIFT_WRAP) as i32
}
```

`match` 是 Rust 的关键字，所以写成 `#[export_name = "match"]`。把它构建为面向 `wasm32-unknown-unknown` 目标的 `cdylib`，并在 release 配置中设置 `panic = "abort"`：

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

无论使用哪种语言，模块都必须满足：

- 是核心（core）WebAssembly 模块，并以 `memory` 为名导出一块线性内存；
- **没有导入**。服务器不给模块提供任何宿主函数，WASI 也不例外，所以导入了任何东西的模块都无法实例化。请面向独立（freestanding）目标构建：Rust 的 `wasm32-unknown-unknown`（不是 WASI 目标），TinyGo 的 `-target=wasm-unknown`。

`mock-server/mockserver-monorepo` 仓库的
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm) 下还有更多规则，包括 Rust 和 Go 的，每个都带有预先构建好的 `.wasm`；它们无需改动即可在本服务器上运行。

## 上传并使用

用一个名称上传模块。请求体就是模块的字节：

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

用已被占用的名称上传会替换那个模块。上传时不检查这些字节：不是模块的文件也会被存下来，之后永远匹配不到任何东西。

然后在请求体匹配器中引用该模块，`"type": "WASM"`。匹配器的其他字段仍然生效，所以下面这个期望会用一份带礼品包装的订单来应答 `POST /orders`：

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

带礼品包装的订单会匹配；不带的不匹配，在没有其他期望时得到 `404`：

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":true}'
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":false}'
```

## 使用前先试一试模块

`POST /mockserver/wasm/test` 会用一个示例请求运行模块，并告诉你它是否匹配，既不保存模块，也不创建期望。可以给出 `module`（模块字节的 base64），或者 `moduleName`（已经上传的模块）：

```bash
curl -s -X POST http://localhost:1080/mockserver/wasm/test -d "{
  \"module\": \"$(base64 < gift_wrap.wasm | tr -d '\n')\",
  \"request\": { \"method\": \"POST\", \"path\": \"/orders\", \"body\": \"{\\\"giftWrap\\\":true}\" }
}"
```

```text
{"matched":true}
```

`request` 接受 `method`、`path`、`body`、`headers` 和 `queryStringParameters`（每个名称对应一个值数组或单个值），以及 `cookies`（每个名称对应一个值）；省略的部分按空请求处理。无法运行的模块会返回
`{"matched":false}`，与实际匹配时一样。未上传的 `moduleName` 返回 `404`，两个字段都没有的请求返回 `400`。

## 不只按请求体匹配

导出 `match_request` 而不是 `match` 的模块可以看到整个请求。如果模块同时有两者，服务器优先使用 `match_request`。它把一个 JSON **请求信封**写到偏移 `0` 处，并调用 `match_request(0, length)`：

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

查询参数和请求头把每个名称映射到一个值列表；cookie 映射到一个值；请求没有请求体时 `body` 为 `null`。信封只会增加字段：更高的 `version` 会增加顶层字段并保留现有字段，所以忽略未知字段的模块可以继续工作。

同一个 [`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/sdk-rust) 目录中的 `mockserver-wasm-sdk` crate 会替你读取信封，没有任何依赖，也不需要 `std`。
`Request` 提供 `method()`、`path()`、`header(name)`（不区分大小写）、`query_param(name)`、`cookie(name)`、`body()`、`field(name)`（请求体的一个顶层 JSON 字段）和 `version()`，而 `export_match_request!` 负责导出该函数。下面这条规则只对某一个租户做礼品包装：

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

`query_param` 和 `cookie` 读取的是信封版本 2 中新增的字段；对没有这些字段的信封，它们返回 `None`。

## 修改响应

同时导出 `shape_response` 的模块可以修改它所匹配的那个期望的响应。匹配之后，服务器会写入一个**整形信封**，其中包含请求信封和期望本来要发送的响应，并调用 `shape_response(0, length)`：

```json
{
  "version": 3,
  "request": { "version": 2, "method": "POST", "path": "/orders", "body": "{\"giftWrap\":true}" },
  "response": { "statusCode": 201, "headers": {}, "body": "{\"id\": \"o-17\", \"wrapping\": \"queued\"}" }
}
```

该函数返回一个 `i64`：高 32 位是其内存中一个 JSON 对象的地址，低 32 位是它的长度；返回 `0` 表示不改动响应。这个对象包含要做的修改：`statusCode` 替换状态码，`headers` 中的每个头替换同名的头并保留其他头，`body` 替换响应体。省略的字段保持不变。

下面这个版本的 gift-wrap 模块返回 `202`，添加一个头，并保留响应体：

```rust
static SHAPED: &[u8] = br#"{"statusCode":202,"headers":{"X-Gift-Wrap":["ribbon"]}}"#;

#[export_name = "shape_response"]
pub extern "C" fn shape_response(_ptr: i32, _len: i32) -> i64 {
    ((SHAPED.as_ptr() as i64) << 32) | SHAPED.len() as i64
}
```

用同一个名称上传它，同一份订单现在就会得到整形后的响应：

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

整形适用于匹配器的请求体为该模块的 `httpResponse` 动作。SDK 提供用于读取信封的 `ShapeEnvelope`、用于写出修改的 `ResponseBuilder`，以及同时导出两个函数的 `export_match_and_shape_response!`。

要预览整形结果，请给 `/mockserver/wasm/test` 同时提供一个 `response`；返回结果会增加 `shaped`，即模块返回的修改内容，模块不做整形时为 `null`：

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

## 管理模块

列出已上传的模块：

```bash
curl -s http://localhost:1080/mockserver/wasm/modules
```

```text
[ "gift-wrap" ]
```

删除一个模块；未上传的名称返回 `404`：

```bash
curl -i -X DELETE "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap"
```

`PUT /mockserver/reset` 会连同期望一起删除所有模块。[仪表盘](dashboard.md)中有一个页面，可以上传、列出和删除模块。

## 模块出错时

WASM 规则**失败时关闭**（fails closed）。模块未上传、无法实例化、没有 `match` 或 `match_request`、触发陷阱（trap）或超时，都视为不匹配，服务器继续检查下一个期望；损坏的模块绝不会意外地应答请求。

整形**失败时安全**（fails safe）。模块触发陷阱、返回的内容不是 JSON 对象、返回其内存之外的地址或超过 1 MiB 的内容时，响应保持期望原本的样子，服务器记录一条警告，每个模块只记一次。

每次调用都有时间限制 `wasmExecutionTimeoutMillis`，默认 5 秒，从实例化模块开始计到调用结束。超出限制的调用会被停止并视为不匹配，所以陷入死循环的规则不会拖住服务器。`0` 表示取消限制。

## 沙箱

每次调用都在一个全新的实例中运行，运行于服务器内部的解释器 wasmi 里。模块没有导入，因此除自己的内存外什么都够不着：文件系统、网络、服务器状态都不行。它的内存限制为 `wasmMaxMemoryPages` 页，每页 64 KiB，默认 16 MiB；请求更多内存的模块不会被实例化。

`/mockserver/wasm/` 端点属于控制平面：开启[控制平面认证](control-plane-auth.md)后，上传、列出、删除和测试模块都需要凭据。任何能上传模块的人都可以在其期望所看到的每个请求上于沙箱中运行代码，所以在不受信任的客户端能访问控制平面的地方，请保持 `wasmEnabled` 关闭。

## 参考

| 属性 | 默认值 | 设置的内容 |
| --- | --- | --- |
| `wasmEnabled` | `false` | 是否可以上传并匹配模块 |
| `wasmMaxMemoryPages` | `256`（16 MiB） | 模块最多可使用的 64 KiB 内存页数 |
| `wasmExecutionTimeoutMillis` | `5000` | 单次调用的时间限制，单位毫秒；`0` 表示不限制 |

每一项同时也是一个环境变量（`MOCKSERVER_WASM_ENABLED`、`MOCKSERVER_WASM_MAX_MEMORY_PAGES`、`MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`）、一个系统属性和属性文件中的一行（[配置](configuration.md)）。

| 端点 | 作用 | 返回 |
| --- | --- | --- |
| `PUT /mockserver/wasm/modules?name=<name>` | 把请求体上传为模块 `<name>` | `201`，`{"status":"loaded","moduleName":"<name>"}`；缺少 `name` 时 `400` |
| `GET /mockserver/wasm/modules` | 列出模块名称 | `200`，一个 JSON 数组 |
| `DELETE /mockserver/wasm/modules?name=<name>` | 删除一个模块 | `200`；没有该模块时 `404` |
| `POST /mockserver/wasm/test` | 用示例请求运行模块 | `200`，`{"matched":…}`；给出 `response` 时还有 `shaped` |

| 导出 | 调用时传入 | 返回 |
| --- | --- | --- |
| `match(ptr, len) -> i32` | 请求体 | 非零表示匹配 |
| `match_request(ptr, len) -> i32` | 请求信封；优先于 `match` | 非零表示匹配 |
| `shape_response(ptr, len) -> i64` | 整形信封，在匹配之后 | 修改内容的地址和长度，或 `0` |
