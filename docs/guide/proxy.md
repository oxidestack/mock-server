# Getting started proxying

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/proxy.md) · [中文](../i18n/zh/guide/proxy.md) · [Español](../i18n/es/guide/proxy.md)
<!-- languages:end -->

mock-server can sit between your code and the real services it calls, as a proxy. Every request passes through to the
real service, and the server records the request and the response that came back. You can then see what your code
really sends, verify it in a test, and turn the recording into expectations that answer without the real service.
This page puts the server in the path once and walks through each of those uses.

```mermaid
sequenceDiagram
    accTitle: mock-server as a proxy between the code under test and the inventory service
    accDescr: The code sends its request to mock-server, which forwards it to the real inventory service, records the request and the response, and passes the response back.
    participant C as Code under test
    participant M as mock-server
    participant I as Inventory service
    C->>M: GET /inventory/42
    Note over M: no expectation matches
    M->>I: GET /inventory/42
    I-->>M: 200 OK, the stock level
    Note over M: records the request and the response
    M-->>C: 200 OK, the stock level
```

The examples on this page, and on the other proxying pages, follow one order service. It asks an inventory service how
many of an item are in stock (`GET /inventory/42`); here mock-server stands between the two.

## Start the server and a service to proxy

Start the server as in [Getting started](getting-started.md#start-the-server):

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.4.0
```

One port, `1080`, takes everything: requests to mock, requests to proxy, and the control-plane requests under
`/mockserver/`, over HTTP, HTTPS, HTTP/2 and SOCKS alike, so the address your code uses as its proxy is the one your
tests send expectations to.

To follow the examples without a real inventory service, start a second server on port `8081` as a stand-in for it,
and give it item 42:

```sh
docker run -d --rm --name inventory -p 8081:1080 quay.io/oxidestack/mock-server:9.4.0
curl -s -X PUT http://localhost:8081/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

From here on, `localhost:8081` is "the real service". With one of your own, use its address instead.

## Send a request through the proxy

Tell `curl` to use the server as its HTTP proxy and ask the inventory service for item 42. The request reaches the
service through the proxy, and the answer comes back unchanged (the example check has no service on port 8081, so it
does not run this block):

```bash nocheck
curl -i -x http://localhost:1080 http://localhost:8081/inventory/42
```

```text
HTTP/1.1 200 OK
Content-Type: application/json
connection: keep-alive
content-length: 27

{"sku": "42", "inStock": 3}
```

No expectation matched the request, so the server forwarded it to the host its URL names. That is the default: a
request for another host that no expectation matches is proxied there, and one addressed to the server itself gets
`404 Not Found`. An unreachable host gets `502 Bad Gateway`.

Your own code is pointed at the proxy the same way, through its HTTP client, its JVM, or the operating system, without
changing what it calls. Three kinds of proxy are on the one port:

| Kind | How the client reaches it | Change to the client |
| --- | --- | --- |
| **Web proxy** (HTTP, and HTTPS through `CONNECT`) | the client's proxy setting, `HTTP_PROXY` and `HTTPS_PROXY` | its proxy setting |
| **SOCKS proxy** (SOCKS4 and SOCKS5) | the client's, the JVM's or the system's SOCKS setting | its SOCKS setting |
| **Port forwarding** | the client calls the server as if it were the service | its base URL, or an `/etc/hosts` entry |

[Configuring the system under test](configuring-sut.md) shows each for common HTTP clients, the JVM and macOS.

## Look at what passed through

Every proxied request is recorded with the response it got. Retrieve them, each request with its response:

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUEST_RESPONSES" -d '{ "path": "/inventory/42" }'
```

The dashboard, at `http://localhost:1080/mockserver/dashboard`, shows the same traffic as it arrives.
[Debugging proxied traffic](debugging-proxied-traffic.md) covers both, and exporting the traffic as HAR or as `curl`
commands; [Network latency](network-latency.md) shows where the time of each request went.

## Verify what your code sent

A test can verify proxied requests exactly as it verifies mocked ones. This one checks that the order service asked
for item 42 once, and that the request went through to the real service rather than to an expectation:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "stand-in-42", "priority": 5, "httpRequest": {"path": "/inventory/42", "headers": {"X-Stand-In": ["true"]}}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"id": "forward-42", "httpRequest": {"path": "/inventory/42"}, "httpOverrideForwardedRequest": {"httpRequest": {"headers": {"Host": ["localhost:1080"], "X-Stand-In": ["true"]}}}}'
curl -s -o /dev/null http://localhost:1080/inventory/42
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "stand-in-42"}'
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=EXPECTATIONS" -d '{"id": "forward-42"}'
-->

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.verify.Verification.verification;

import org.mockserver.client.MockServerClient;
import org.mockserver.verify.Disposition;
import org.mockserver.verify.VerificationTimes;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.verify(
    verification()
        .withRequest(request().withMethod("GET").withPath("/inventory/42"))
        .withDisposition(Disposition.FORWARDED)
        .withTimes(VerificationTimes.exactly(1))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

// at least once and at most once, forwarded or mocked
await mockServer.verify({ method: 'GET', path: '/inventory/42' }, 1, 1);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, VerificationTimes

mock_server = MockServerClient("localhost", 1080)

# forwarded or mocked
mock_server.verify(
    HttpRequest(method="GET", path="/inventory/42"),
    VerificationTimes.exactly(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "disposition": "FORWARDED",
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

<!-- /tabs -->

Because the server also recorded what the inventory service answered, a verification can check the response too: that
the service answered `200`, or that its body matches a JSON schema. [Verifying proxied
requests](proxy-verification.md) covers that, and the `disposition` field.

## Replay without the real service

A recording becomes expectations: each recorded request is a request matcher, and the response it got is the action.
Turn everything the proxy recorded into active expectations in one call:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/recordings/promote
```

From then on the server answers those requests itself, and the stand-in service can go:

```sh
docker stop inventory
```

[Record and replay](record-and-replay.md) covers recording in one call, merging a recording into a few reusable
expectations, and exporting it as JSON or as code for your client.

## Mock some requests, proxy the rest

Expectations take precedence over proxying. Add one for the request you want to control, and every other request still
goes through to the real service. To see how the order service behaves when item 42 is out of stock, while every other
item comes from the real inventory:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 0}"
  },
  "priority": 10
}
```

[Isolating a single service](isolating-single-service.md) takes this further: route one service to a copy running on
your machine, the rest to a shared environment, and switch between mocking only, proxying unmatched requests and
capturing all traffic (`SIMULATE`, `SPY`, `CAPTURE`).

## How the server handles proxied traffic

### HTTPS

An HTTPS client sends `CONNECT inventory.example.com:443` and then speaks TLS through the tunnel. The server answers the
TLS itself, with a certificate for `inventory.example.com` that it signs with its own certificate authority (CA), so it
can read and record the traffic, and opens its own TLS connection to the real service. The client must trust that CA.
The server hands it out, with the proxy settings for common tools, at `/mockserver/proxyConfiguration`:

```bash
curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
```

Then point the client at it, for example `curl --cacert mock-server-ca.pem -x http://localhost:1080 https://...`, or
`SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS` and `REQUESTS_CA_BUNDLE` for most runtimes. The built-in CA's private key is
public; for anything shared, start the server with `run --proxy-setup` to make a CA of its own ([TLS](tls.md)).

### HTTP/2

A client may speak HTTP/2 to the server over TLS. By default the server forwards every request over HTTP/1.1; two
[configuration properties](configuration.md#forward-upstream-requests-using-http2) change that:

| Property | Default | What it does |
| --- | --- | --- |
| `forwardProxyHttp2Enabled` | `false` | a request that arrived over HTTP/2 is forwarded over HTTP/2 |
| `forwardProxyHttp2Upgrade` | `false` | every TLS forward offers HTTP/2 to the service, falling back to HTTP/1.1 |

HTTP/2 to the service is negotiated over TLS only; plain HTTP is always forwarded over HTTP/1.1. Turn on
`forwardProxyHttp2Upgrade` for a service that holds back the head of a streamed response over HTTP/1.1.

### WebSockets

A WebSocket upgrade (`Upgrade: websocket`) that no WebSocket expectation matches is relayed to the real service, over
`ws` or `wss`. The client gets the service's handshake response, with its `Set-Cookie` headers and the agreed
subprotocol but without connection-level headers such as `Keep-Alive` and `Proxy-*`; extensions such as compression are
not negotiated through the relay. Then frames flow both ways until either side closes. The server records the
connection and its frames (text, binary, ping, pong, close), up to `webSocketProxyMaxRecordedFrames` frames per
connection (`1000`; `0` records only the handshake). This covers HTTP/1.1 upgrades over plain and TLS connections.

A service whose handshake selects a subprotocol the client did not offer is refused: the client is answered `502`. A
frame with the wrong mask bit (a client's frames are masked, a service's are not) is not relayed: its sender is closed
with `1002` (protocol error) and the other side with `1001` (going away).

### Compressed responses

The server passes the client's `Accept-Encoding` on to the service, in its order and with its `q` values, leaving out
the encodings it cannot decompress itself: it decompresses `gzip`, `deflate`, `snappy` and `zstd`, not `br`. A client
that sends no `Accept-Encoding` has none sent for it, and when none of its encodings remain, the service is asked for
`identity`. A response compressed in one of those encodings is recorded readable, and passed to the client decompressed,
without its `Content-Encoding` header and with the service's `Vary` header.

### Requests from AI tools

Coding assistants and AI libraries send HTTPS requests to model APIs and MCP servers; [Inspecting AI agent
traffic](ai-traffic-inspection.md) sets each one up to go through the proxy.

## Where to go next

| To | Read |
| --- | --- |
| point an HTTP client, the JVM or macOS at the proxy | [Configuring the system under test](configuring-sut.md) |
| turn a recording into expectations, or into client code | [Record and replay](record-and-replay.md) |
| verify proxied requests and the responses they got | [Verifying proxied requests](proxy-verification.md) |
| inspect, export and share recorded traffic | [Debugging proxied traffic](debugging-proxied-traffic.md) |
| find where the time of a slow request went | [Network latency](network-latency.md) |
| run one service locally and proxy the rest | [Isolating a single service](isolating-single-service.md) |
| change how the server forwards: timeouts, retries, upstream proxies | [Configuration](configuration.md#proxying-configuration) |
