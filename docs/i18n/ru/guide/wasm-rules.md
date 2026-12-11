# Правила WASM

<!-- languages:begin -->
[English](../../../guide/wasm-rules.md) · **Русский** · [中文](../../zh/guide/wasm-rules.md) · [Español](../../es/guide/wasm-rules.md)
<!-- languages:end -->
<!-- translation of docs/guide/wasm-rules.md: a46061aebd70 -->

Правило WASM это модуль WebAssembly, который вы загружаете в mock-server и называете в сопоставителе запросов. Сервер
запускает его для каждого запроса, который видит сопоставитель, и модуль решает, подходит ли запрос; он может также изменить
ответ, которым отвечает ожидание. Используйте его, когда условие задаётся кодом, а не шаблоном: сумма по позициям
заказа, контрольная сумма, правило, общее с имитируемым сервисом. Писать его можно на любом языке, который
компилируется в самостоятельный модуль WebAssembly, например на Rust или TinyGo.

<!-- example-env: MOCKSERVER_WASM_ENABLED=true -->

```mermaid
sequenceDiagram
    accTitle: Правило WASM решает, подходит ли запрос заказа
    participant T as Ваш тест
    participant M as mock-server
    participant W as модуль gift-wrap
    participant C as Тестируемый код
    T->>M: PUT /mockserver/wasm/modules?name=gift-wrap
    T->>M: PUT /mockserver/expectation, тело типа WASM
    C->>M: POST /orders
    M->>W: match(0, длина тела)
    W-->>M: 1
    M-->>C: 201 Created
```

Примеры на этой странице имитируют сервис заказов. Заказы, которые просят подарочную упаковку (`"giftWrap":true` в
теле), получают собственный ответ; правило WASM их распознаёт.

## Включение правил WASM

По умолчанию правила WASM выключены. Запустите сервер с `wasmEnabled`, равным `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_WASM_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

С бинарником задайте ту же переменную окружения или передайте `-Dmockserver.wasmEnabled=true`. Пока параметр выключен,
каждая конечная точка `/mockserver/wasm/` отвечает `403 Forbidden` с сообщением
`WASM support is disabled; set wasmEnabled=true to enable`, а сопоставитель WASM не подходит ни к чему.

## Написание правила

Самое маленькое правило экспортирует функцию `match`, которая принимает указатель и длину и возвращает `i32`. Перед её
вызовом сервер записывает тело запроса в UTF-8 по смещению `0` памяти модуля и передаёт `0` и длину тела. Ненулевой
результат означает, что запрос подходит.

Вот крейт на Rust с правилом gift-wrap:

```rust
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const GIFT_WRAP: &[u8] = b"\"giftWrap\":true";

/// Вызывается с телом запроса по адресу `ptr`; 1 означает, что запрос подходит.
#[export_name = "match"]
pub extern "C" fn matches(ptr: i32, len: i32) -> i32 {
    if len <= 0 {
        return 0;
    }
    let body = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    body.windows(GIFT_WRAP.len()).any(|w| w == GIFT_WRAP) as i32
}
```

`match` это ключевое слово Rust, отсюда `#[export_name = "match"]`. Соберите его как `cdylib` для цели
`wasm32-unknown-unknown`, с `panic = "abort"` в профиле release:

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

Каким должен быть модуль на любом языке:

- базовый (core) модуль WebAssembly с одной линейной памятью, экспортированной как `memory`;
- **без импортов**. Сервер не даёт модулю никаких функций хоста, включая WASI, поэтому модуль, который что-либо
  импортирует, нельзя создать. Собирайте под автономную (freestanding) цель: `wasm32-unknown-unknown` в Rust (не цель
  WASI), `-target=wasm-unknown` в TinyGo.

В репозитории `mock-server/mockserver-monorepo` есть и другие правила в каталоге
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm), на Rust и Go, у каждого
с готовым `.wasm`; на этом сервере они работают без изменений.

## Загрузка и использование

Загрузите модуль под именем. Тело запроса это байты модуля:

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

Загрузка под уже занятым именем заменяет этот модуль. Байты при загрузке не проверяются: файл, не являющийся модулем,
сохраняется и после этого ни к чему не подходит.

Затем назовите модуль в сопоставителе тела, `"type": "WASM"`. Остальные поля сопоставителя по-прежнему действуют, так что это
ожидание отвечает на `POST /orders` заказом с подарочной упаковкой:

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

Заказ с подарочной упаковкой подходит; заказ без неё нет, и при отсутствии других ожиданий получает `404`:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":true}'
curl -i -X POST http://localhost:1080/orders -d '{"sku": "42", "giftWrap":false}'
```

## Проверка модуля перед использованием

`POST /mockserver/wasm/test` запускает модуль на образце запроса и сообщает, подошёл ли он, не сохраняя модуль и не
создавая ожидание. Укажите либо `module`, байты модуля в base64, либо `moduleName`, уже загруженный модуль:

```bash
curl -s -X POST http://localhost:1080/mockserver/wasm/test -d "{
  \"module\": \"$(base64 < gift_wrap.wasm | tr -d '\n')\",
  \"request\": { \"method\": \"POST\", \"path\": \"/orders\", \"body\": \"{\\\"giftWrap\\\":true}\" }
}"
```

```text
{"matched":true}
```

`request` принимает `method`, `path`, `body`, `headers` и `queryStringParameters` (массив значений или одно значение
для каждого имени), а также `cookies` (одно значение для каждого имени); если что-то опущено, запрос пустой. Модуль,
который не удаётся выполнить, отвечает `{"matched":false}`, как и при сопоставлении. `moduleName`, которого нет среди
загруженных, даёт `404`, а запрос без обоих полей `400`.

## Сопоставление не только по телу

Модуль, который вместо `match` экспортирует `match_request`, видит запрос целиком. Если в модуле есть обе функции,
сервер предпочитает `match_request`. Он записывает **конверт запроса** в JSON по смещению `0` и вызывает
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

В параметрах запроса и заголовках каждому имени соответствует список значений; cookie соответствует одно значение;
`body` равно `null`, если у запроса нет тела. Конверт только получает новые поля: более поздняя `version` добавляет поля
верхнего уровня и сохраняет эти, поэтому модуль, игнорирующий незнакомые поля, продолжает работать.

Крейт `mockserver-wasm-sdk` в том же каталоге
[`examples/wasm`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/wasm/sdk-rust) читает конверт
за вас, без зависимостей и без `std`. У `Request` есть `method()`, `path()`, `header(name)` (в любом регистре),
`query_param(name)`, `cookie(name)`, `body()`, `field(name)` (поле верхнего уровня JSON-тела) и `version()`, а
`export_match_request!` экспортирует функцию. Правило, которое подтверждает подарочную упаковку только для одного
арендатора:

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

`query_param` и `cookie` читают поля, добавленные в версии 2 конверта; на конверте без них они возвращают `None`.

## Изменение ответа

Модуль, который дополнительно экспортирует `shape_response`, может изменить ответ ожидания, к которому он подошёл. После
совпадения сервер записывает **конверт формирования**, то есть конверт запроса и ответ, который отправило бы ожидание,
и вызывает `shape_response(0, length)`:

```json
{
  "version": 3,
  "request": { "version": 2, "method": "POST", "path": "/orders", "body": "{\"giftWrap\":true}" },
  "response": { "statusCode": 201, "headers": {}, "body": "{\"id\": \"o-17\", \"wrapping\": \"queued\"}" }
}
```

Функция возвращает `i64`: адрес JSON-объекта в её памяти в старших 32 битах, его длину в младших 32 битах или `0`, чтобы
оставить ответ как есть. Объект содержит изменения: `statusCode` заменяет статус, каждый заголовок из `headers`
заменяет заголовок с тем же именем и не трогает остальные, `body` заменяет тело. Опущенное поле остаётся прежним.

Эта версия модуля gift-wrap отвечает `202`, добавляет заголовок и сохраняет тело:

```rust
static SHAPED: &[u8] = br#"{"statusCode":202,"headers":{"X-Gift-Wrap":["ribbon"]}}"#;

#[export_name = "shape_response"]
pub extern "C" fn shape_response(_ptr: i32, _len: i32) -> i64 {
    ((SHAPED.as_ptr() as i64) << 32) | SHAPED.len() as i64
}
```

Загрузите его под тем же именем, и тот же заказ теперь получит изменённый ответ:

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

Формирование применяется к действию `httpResponse`, у которого тело сопоставителя это модуль. В SDK есть `ShapeEnvelope` для
чтения конверта, `ResponseBuilder` для записи изменений и `export_match_and_shape_response!`, который экспортирует
обе функции.

Чтобы посмотреть, как сработает формирование, передайте в `/mockserver/wasm/test` ещё и `response`; в ответе появится
`shaped`, то есть изменения, которые возвращает модуль, или `null`, если модуль ответ не меняет:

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

## Управление модулями

Список загруженных модулей:

```bash
curl -s http://localhost:1080/mockserver/wasm/modules
```

```text
[ "gift-wrap" ]
```

Удаление модуля; имя, которого нет среди загруженных, даёт `404`:

```bash
curl -i -X DELETE "http://localhost:1080/mockserver/wasm/modules?name=gift-wrap"
```

`PUT /mockserver/reset` удаляет все модули вместе с ожиданиями. В [дашборде](dashboard.md) есть страница, на
которой модули загружают, перечисляют и удаляют.

## Когда модуль даёт сбой

Правило WASM **отказывает закрытым образом** (fails closed). Модуль, который не загружен, не может быть создан, не имеет `match`
или `match_request`, завершается аварийно (trap) или не укладывается во время, не подходит, и сервер переходит к
следующему ожиданию; сломанный модуль никогда не ответит на запрос случайно.

Формирование **отказывает безопасно** (fails safe). Модуль, который завершается аварийно, возвращает не JSON-объект,
адрес за пределами своей памяти или более 1 МиБ, оставляет ответ таким, каким его задало ожидание, а сервер пишет
предупреждение, один раз на модуль.

У каждого вызова есть предел времени, `wasmExecutionTimeoutMillis`, по умолчанию 5 секунд, считая от создания
экземпляра модуля до конца вызова. Вызов, превысивший его, останавливается и считается несовпадением, так что правило,
застрявшее в цикле, не задержит сервер. `0` снимает предел.

## Песочница

Каждый вызов выполняется в новом экземпляре в интерпретаторе внутри сервера, wasmi. У модуля нет импортов, поэтому он не
достаёт ничего за пределами собственной памяти: ни файловой системы, ни сети, ни состояния сервера. Его память
ограничена `wasmMaxMemoryPages` страниц по 64 КиБ, по умолчанию 16 МиБ; модуль, который просит больше, не создаётся.

Конечные точки `/mockserver/wasm/` входят в control plane: при включённой
[аутентификации control plane](control-plane-auth.md) для загрузки, перечисления, удаления и проверки модулей нужны
учётные данные. Тот, кто может загрузить модуль, может выполнять код в песочнице при каждом запросе, который видят его
ожидания, поэтому держите `wasmEnabled` выключенным там, где к control plane имеют доступ недоверенные клиенты.

## Справка

| Свойство | По умолчанию | Что задаёт |
| --- | --- | --- |
| `wasmEnabled` | `false` | можно ли загружать модули и сопоставлять по ним |
| `wasmMaxMemoryPages` | `256` (16 МиБ) | наибольшее число страниц памяти по 64 КиБ, которое может использовать модуль |
| `wasmExecutionTimeoutMillis` | `5000` | предел времени одного вызова в миллисекундах; `0` для отсутствия предела |

Каждое из них есть и переменная окружения (`MOCKSERVER_WASM_ENABLED`, `MOCKSERVER_WASM_MAX_MEMORY_PAGES`,
`MOCKSERVER_WASM_EXECUTION_TIMEOUT_MILLIS`), и системное свойство, и строка файла свойств
([Конфигурация](configuration.md)).

| Конечная точка | Что делает | Ответ |
| --- | --- | --- |
| `PUT /mockserver/wasm/modules?name=<name>` | загружает тело как модуль `<name>` | `201`, `{"status":"loaded","moduleName":"<name>"}`; `400` без `name` |
| `GET /mockserver/wasm/modules` | перечисляет имена модулей | `200`, JSON-массив |
| `DELETE /mockserver/wasm/modules?name=<name>` | удаляет модуль | `200`; `404`, если его нет |
| `POST /mockserver/wasm/test` | запускает модуль на образце запроса | `200`, `{"matched":…}` и `shaped`, когда передан `response` |

| Экспорт | Вызывается с | Возвращает |
| --- | --- | --- |
| `match(ptr, len) -> i32` | тело запроса | ненулевое значение, если подходит |
| `match_request(ptr, len) -> i32` | конверт запроса; предпочтительнее `match` | ненулевое значение, если подходит |
| `shape_response(ptr, len) -> i64` | конверт формирования, после совпадения | адрес и длина изменений или `0` |
