# Callbacks

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/callbacks.md) · [中文](../i18n/zh/guide/callbacks.md) · [Español](../i18n/es/guide/callbacks.md)
<!-- languages:end -->

A callback hands a matched request to code, which decides the answer: a function in your test, or a class in a
callback plugin the server loads. Use one when no fixed response, [template](response-templates.md) or
[scenario](stateful-scenarios.md) can express the answer, for example when it needs state your test keeps.

The examples mock the inventory service of [Getting started](getting-started.md): `POST /inventory/42/reserve` takes
one of item 42 out of stock, and the test keeps the stock count.

## Answer from a function in your test

The Java, JavaScript and Python clients can register a function as the action. The client opens a WebSocket to the
server, and the server sends each matched request over it and waits for the function's response:

```mermaid
sequenceDiagram
    accTitle: A closure callback answers through the test's WebSocket
    participant T as Your test (client)
    participant M as mock-server
    participant C as Code under test
    T->>M: open the callback WebSocket
    T->>M: PUT /mockserver/expectation (action: this WebSocket)
    C->>M: POST /inventory/42/reserve
    M->>T: the request, over the WebSocket
    T-->>M: 201, from your function
    M-->>C: 201 Created
```

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import java.util.concurrent.atomic.AtomicInteger;
import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);
AtomicInteger stock = new AtomicInteger(3);

mockServer
    .when(request().withMethod("POST").withPath("/inventory/42/reserve"))
    .respond(httpRequest ->
        stock.get() > 0
            ? response().withStatusCode(201).withBody("{\"inStock\": " + stock.decrementAndGet() + "}")
            : response().withStatusCode(409).withBody("{\"error\": \"sold out\"}")
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);
let stock = 3;

await mockServer.mockWithCallback(
  { method: 'POST', path: '/inventory/42/reserve' },
  (request) =>
    stock > 0
      ? { statusCode: 201, body: JSON.stringify({ inStock: --stock }) }
      : { statusCode: 409, body: '{"error": "sold out"}' }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)
stock = {"count": 3}

def reserve(request: HttpRequest) -> HttpResponse:
    if stock["count"] > 0:
        stock["count"] -= 1
        return HttpResponse(status_code=201, body=f'{{"inStock": {stock["count"]}}}')
    return HttpResponse(status_code=409, body='{"error": "sold out"}')

mock_server.when(
    HttpRequest(method="POST", path="/inventory/42/reserve")
).respond(reserve)
```

<!-- /tabs -->

The function receives the request as the client's request model and returns a response; it may also create further
expectations, since it runs in your test with the client at hand. The callback lives as long as the client's WebSocket:
when the test process ends, the expectation has no one to ask. The action the client stores is an
`httpResponseObjectCallback` naming its WebSocket; the REST API cannot create one by itself.

The server keeps at most `maxWebSocketExpectations` callback WebSockets (default `1500`); past that the oldest are
replaced ([Configuration](configuration.md)). In the Java client each callback expectation has a WebSocket client of
its own, with few threads; for a heavy load on one callback, raise `webSocketClientEventLoopThreadCount` in the test's
JVM (`ConfigurationProperties.webSocketClientEventLoopThreadCount(n)`). It is a setting of the client, so the server
ignores it.

## Change a forwarded request

A function can also decide how to forward: it receives the request and returns the request to send, and an optional
second function receives the request sent and the response that came back, and returns the response to give.

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/.*"))
    .forward(
        httpRequest -> request()
            .withPath(httpRequest.getPath().getValue().replace("/inventory/", "/v2/stock/"))
            .withHeader("Host", "inventory.svc:8080"),
        (httpRequest, httpResponse) -> httpResponse.withHeader("X-Served-By", "inventory-v2")
    );
```

**JavaScript**

```javascript
await mockServer.mockWithForwardCallback(
  { path: '/inventory/.*' },
  (request) => ({
    ...request,
    path: request.path.replace('/inventory/', '/v2/stock/'),
    headers: { ...request.headers, Host: ['inventory.svc:8080'] },
  })
);
```

**Python**

```python
def to_v2(request: HttpRequest) -> HttpRequest:
    return HttpRequest(
        method=request.method,
        path=request.path.replace("/inventory/", "/v2/stock/"),
        headers={"Host": ["inventory.svc:8080"]},
    )

def mark(request: HttpRequest, response: HttpResponse) -> HttpResponse:
    return HttpResponse(
        status_code=response.status_code,
        headers={"X-Served-By": ["inventory-v2"]},
        body=response.body,
    )

mock_server.when(HttpRequest(path="/inventory/.*")).forward(to_v2, mark)
```

<!-- /tabs -->

The JavaScript client takes the request function only. For changes that do not need code, an
[override or a modifier](forward-actions.md#change-the-request-or-the-answer) is simpler and needs no open connection.

## Answer from a callback plugin

A class callback names a class, and the server runs it. This server runs no Java: the classes come from **callback
plugins**, native or WASM modules built with `mock-server-callback-sdk` that export classes by name, so the
expectation's JSON names a class as it would name a Java one:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponseClassCallback": { "callbackClass": "com.example.inventory.ReserveCallback" }
}'
```

Start the server with the plugins listed in `mockserver.callbackPlugins` (`MOCKSERVER_CALLBACK_PLUGINS`), files or
directories separated by `:`. The image already reads `/libs` and `/extensions`, so a plugin mounted there loads
(the static image loads WASM plugins, not native ones):

```bash nocheck
mock-server run -p 1080 -Dmockserver.callbackPlugins=inventory-callbacks.wasm
```

Plugins load at start-up, each reported on stderr; one that fails to load is reported and skipped. A class name no
plugin exports is not found, and the requests the expectation matches get `404`, as here, where no plugin is loaded:

```bash status=404
curl -i -X POST http://localhost:1080/inventory/42/reserve
```

| Action | The class implements | It receives | It returns |
| --- | --- | --- | --- |
| `httpResponseClassCallback` | `ExpectationResponseCallback` | the request | the response |
| `httpForwardClassCallback` | `ExpectationForwardCallback` | the request | the request to forward |
| `httpForwardClassCallback` | `ExpectationForwardAndResponseCallback` | the request; then the request sent and the response | the request to forward; then the response to give |

In Java, `.respond(callback("..."))` and `.forward(callback("..."))` (`HttpClassCallback.callback`) create
them; any client can send the JSON. [Callback plugins](../callback-plugins.md) shows how to write and build one, and how
a callback's error is logged; the Java launcher for in-JVM tests passes its plugins the same way
([Java launcher](../java-launcher.md)).

## Reference

| Action | Created by | Answered by |
| --- | --- | --- |
| `httpResponseObjectCallback` | a client's function callback (`respond(fn)`, `mockWithCallback`) | your function, over the client's WebSocket |
| `httpForwardObjectCallback` | a client's forward callback (`forward(fn)`, `mockWithForwardCallback`) | your functions, over the client's WebSocket |
| `httpResponseClassCallback` | `{ "callbackClass": "..." }` | a callback plugin's class |
| `httpForwardClassCallback` | `{ "callbackClass": "..." }` | a callback plugin's class |

Every callback action takes a `delay`, fixed or [drawn from a distribution](response-actions.md#random-delays).
