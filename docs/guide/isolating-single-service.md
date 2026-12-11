# Isolating a single service

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/isolating-single-service.md) · [中文](../i18n/zh/guide/isolating-single-service.md) · [Español](../i18n/es/guide/isolating-single-service.md)
<!-- languages:end -->

Sometimes you want to run one service on your machine, in a debugger, while everything it talks to and everything that
talks to it stays in a shared environment. mock-server can sit in front of that environment and route by request:
the requests for your service go to the copy on your machine, every other request goes on to the environment. This
page sets that up, and then covers the operating modes, which decide what happens to requests no rule matches.

## The setup

The example is a single-page web shop. The browser loads the page and its scripts from a web server, and calls two
services from them: the inventory service under `/api/inventory/` and the orders service under `/api/orders/`. All
three run in a shared test environment behind `shop-qa.example.com`. You want to debug the inventory service: run it
on your machine on port `8080`, and leave the rest where it is.

```mermaid
flowchart LR
    accTitle: mock-server routes one service to a local copy and the rest to the test environment
    B[Browser] --> M[mock-server on localhost:1080]
    M -->|/api/inventory/...| L[Inventory service in your debugger, localhost:8080]
    M -->|everything else| Q[shop-qa.example.com:443]
    Q --> W[Web server: page and scripts]
    Q --> O[Orders service]
```

Point the browser at `http://localhost:1080` instead of the environment, and give the server two forwarding rules.

## Route one service to your machine

A **forward action** sends a matching request on to another host and port, and passes the answer back. Two
expectations make the routes: one forwards `/api/inventory/` to your machine over HTTP, and one, with a lower priority,
forwards everything else to the environment over HTTPS. The higher priority is tried first, so your service gets its
requests and the catch-all the rest.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.matchers.TimeToLive;
import org.mockserver.matchers.Times;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

// the inventory service: to the copy in your debugger
mockServer
    .when(request().withPath("/api/inventory/.*"), Times.unlimited(), TimeToLive.unlimited(), 10)
    .forward(forward().withHost("127.0.0.1").withPort(8080).withScheme(HttpForward.Scheme.HTTP));

// everything else: to the test environment
mockServer
    .when(request().withPath("/.*"))
    .forward(forward().withHost("shop-qa.example.com").withPort(443).withScheme(HttpForward.Scheme.HTTPS));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// the inventory service: to the copy in your debugger
await mockServer.mockAnyResponse({
  httpRequest: { path: '/api/inventory/.*' },
  httpForward: { host: '127.0.0.1', port: 8080, scheme: 'HTTP' },
  priority: 10,
});

// everything else: to the test environment
await mockServer.mockAnyResponse({
  httpRequest: { path: '/.*' },
  httpForward: { host: 'shop-qa.example.com', port: 443, scheme: 'HTTPS' },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

mock_server = MockServerClient("localhost", 1080)

# the inventory service: to the copy in your debugger
mock_server.when(HttpRequest(path="/api/inventory/.*"), priority=10).forward(
    HttpForward(host="127.0.0.1", port=8080, scheme="HTTP")
)

# everything else: to the test environment
mock_server.when(HttpRequest(path="/.*")).forward(
    HttpForward(host="shop-qa.example.com", port=443, scheme="HTTPS")
)
```

**REST API**

```bash status=201
# the inventory service: to the copy in your debugger
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/api/inventory/.*" },
  "httpForward": { "host": "127.0.0.1", "port": 8080, "scheme": "HTTP" },
  "priority": 10
}'

# everything else: to the test environment
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/.*" },
  "httpForward": { "host": "shop-qa.example.com", "port": 443, "scheme": "HTTPS" }
}'
```

<!-- /tabs -->

Both answer any number of times for as long as the server runs. Every request is recorded on the way, so the dashboard
(`/mockserver/dashboard`) shows what the browser sent to which service, and a test can verify it ([Verifying proxied
requests](proxy-verification.md)). The control plane stays at `/mockserver/` and is never forwarded.

Start the server with its image or binary, as in [Getting started](getting-started.md#start-the-server), before you
create the rules: there is no launcher that starts it from a Node.js script. To route more services, add a rule per
path prefix; to change the debugged service, clear its rule ([Clearing and resetting](clearing-and-resetting.md)) and
add another.

### Routes in the configuration

The same routes can be fixed at start-up, with no expectation, as [proxyPass mappings](configuration.md#proxypass-mappings):
each forwards a path prefix to a target URL, the first matching prefix wins, and expectations are tried first, so a
test can still mock a single call.

```sh
docker run --rm -p 1080:1080 \
  -e MOCKSERVER_PROXY_PASS='[{"pathPrefix": "/api/inventory/", "targetUri": "http://host.docker.internal:8080/api/inventory/"}, {"pathPrefix": "/", "targetUri": "https://shop-qa.example.com/"}]' \
  quay.io/oxidestack/mock-server:9.2.1
```

## Mock some calls and pass the rest through

A forward expectation per route says exactly where each request goes. When most requests should simply reach the real
service, write expectations only for the calls you want to change, and let the server proxy every request no
expectation matches. Whether it does is the **operating mode**:

| Mode | A request an expectation matches | A request nothing matches | For |
| --- | --- | --- | --- |
| `SIMULATE` | gets the expectation's action | `404 Not Found` | a test against expectations only |
| `SPY` | gets the expectation's action | is proxied to the host it names, and recorded | mocking a few calls and passing the rest through |
| `CAPTURE` | gets the expectation's action | is proxied to the host it names, and recorded | recording all traffic, usually with no expectations, to replay later |

`SPY` and `CAPTURE` behave the same; the name says what you mean to do. All three set one property,
`attemptToProxyIfNoMatchingExpectation`, which is on by default, so a new server is in `SPY` mode. A request reaches the
server as a proxy request (through a client's proxy setting, a `CONNECT` tunnel or SOCKS) when it names another host;
one addressed to the server itself has nowhere to go, and gets `404` in every mode. Port forwarding (`proxyRemoteHost`)
and proxyPass mappings forward in every mode, `SIMULATE` included.

Change the mode at any time, without a restart:

<!-- tabs -->

**Java**

```java
import org.mockserver.mock.MockMode;

mockServer.setMode(MockMode.SIMULATE);
```

**JavaScript**

```javascript
await mockServer.setMode('SIMULATE');
```

**Python**

```python
from mockserver import MockMode

mock_server.set_mode(MockMode.SIMULATE)
```

**REST API**

```bash
curl -s -X PUT "http://localhost:1080/mockserver/mode?mode=SIMULATE"
```

<!-- /tabs -->

The server answers with the mode it is now in; an unknown mode gets `400`. Ask for the current one at any time:

```bash
curl -s http://localhost:1080/mockserver/mode
```

```json
{"mode":"SIMULATE","proxyUnmatchedRequests":false}
```

`proxyUnmatchedRequests` says whether unmatched requests are proxied: `true` in `SPY` and `CAPTURE`. `GET` reports the
mode last set, as long as the property still agrees with it; a `PUT /mockserver/configuration` can change the property
too. What `CAPTURE` recorded comes back as expectations, ready to replay ([Record and
replay](record-and-replay.md#retrieving-recorded-expectations)).
