# Getting started proxying

How to put mock-server in the path of a system's traffic as a proxy, and what you can do with the traffic it records:
analyse it, record and replay it, verify it.

This page is an overview; each topic on it has a page of its own, linked from its section.

As an in-path HTTP(S) proxy, mock-server records every request and response that flows through it — including HTTPS,
which it can decrypt transparently with an auto-generated certificate. That means you can **capture how a system really
behaves and replay it as deterministic mocks without changing a line of application code**: point your clients at
mock-server, run your scenarios, then analyse, verify, or record and replay the captured traffic.

To use mock-server to analyse an existing system:

0. [Start the server](#0-start-the-server)
1. [Configure clients](#1-configure-clients)
2. Run scenarios
3. [Analyse behaviour](#2-analysing-behaviour)

![Recording requests with the mock-server proxy](../../site/src/assets/upstream/recording_requests_with_mockserver_proxy.png)

To use mock-server to verify requests:

0. [Start the server](#0-start-the-server)
1. [Configure clients](#1-configure-clients)
2. Run your test scenarios
3. [Verify requests](#3-verify-requests)

![Verifying requests with the mock-server proxy](../../site/src/assets/upstream/system_under_test_with_mockserver_proxy_different_numbering.png)

For example code see [Examples](examples.md).

**Inspecting AI agent traffic?** If you want to see the HTTPS calls that Claude Code, OpenCode, or Python AI libraries
send to LLM APIs and MCP servers, see *Inspecting agent traffic*. It covers proxy setup, CA trust, and per-tool
configuration for AI tools.

**Proxying WebSockets?** mock-server also proxies WebSocket connections. When a client opens a WebSocket (an HTTP
`Upgrade: websocket` request) through mock-server and no matching WebSocket expectation exists, mock-server connects to
the real upstream WebSocket server (over `ws` or `wss`), relays the handshake, and then relays messages in both
directions until either side closes. The client receives the headers the upstream sent with its handshake response, such
as `Set-Cookie` and the agreed subprotocol, except connection-level headers such as `Keep-Alive` and `Proxy-*`;
WebSocket extensions such as compression are not negotiated through the relay. The relayed frames (text, binary, ping,
pong, close) are recorded alongside the connection so you can inspect them with recorded requests ([Verification](verification.md)) and
in the dashboard. The number of frames recorded per connection is capped by the `webSocketProxyMaxRecordedFrames`
[configuration property](configuration.md) (default 1000; set to 0 to record only the handshake). This covers HTTP/1.1
WebSocket upgrades over plain and TLS upstreams.

**Compressed responses.** When mock-server forwards or proxies a request, it passes on the client's own
`Accept-Encoding` header, keeping its order and `q` values but leaving out any compression it cannot decompress (it
decompresses `gzip`, `deflate`, `snappy` and `zstd`; not `br`). That way the server receives the client's real
preferences, and mock-server can still decompress whatever the server sends back, so recorded responses and the
dashboard show readable bodies. A client that sends no `Accept-Encoding` has none sent on its behalf; if none of the
client's choices can be decompressed, the server is asked for `identity` (no compression). A response compressed in one
of those ways is passed back to the client decompressed, without its `Content-Encoding` header, and with any `Vary`
header the server sent.

> [!NOTE]
> MockServer decompresses `br` when the Brotli4j library is on its class path. Its image does not have that library,
> and neither does this server: a client's `br` is left out of the forwarded `Accept-Encoding`, as on MockServer's
> image.

## 0. Start the server

The fastest way to run mock-server is its image; the server mocks and proxies HTTP and HTTPS on one port, `1080` by
default:

```sh
docker run --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Confirm it is up; the status endpoint answers `200` once the server is ready:

```bash
curl -i -X PUT http://localhost:1080/mockserver/status
```

[Getting started](getting-started.md#0-start-the-server) lists every other way to run it (the binary, Helm, the Java
launcher, Testcontainers, a centralised deployment) and where to get each. Every one serves the control plane and the
data plane on one port, over HTTP, HTTPS or SOCKS, so the same port is the proxy your clients are pointed at.

## 1. Configure clients

The page on [configuring clients](configuring-sut.md) gives full details on how to configure clients to proxy requests
via mock-server and includes code examples for the following clients:

- [Java JDK HttpURLConnection](configuring-sut.md#java-jdk-httpurlconnection-http)
- [Apache HttpClient](configuring-sut.md#apache-httpclient-http)
- [Spring RestTemplate](configuring-sut.md#spring-resttemplate)
- [Google HTTP Client](configuring-sut.md#google-http-client-http)
- [Jetty HttpClient](configuring-sut.md#jetty-httpclient)
- [Jersey Client](configuring-sut.md#jersey-client)
- [Grizzly AsyncHttpClient](configuring-sut.md#grizzly-asynchttpclient)
- [Java Virtual Machine Network Stack](configuring-sut.md#jvm-configuration)
- [Apple Mac HTTP & HTTPS (i.e. Chrome, Safari, Firefox,
  etc)](configuring-sut.md#apple-mac-http-and-https-chrome-safari-firefox)
- [Apple Mac Network Stack (i.e. SOCKS)](configuring-sut.md#apple-mac-network-stack-socks)

## 2. Analysing behaviour

To analyse the requests that a system makes, the proxy records all requests and their corresponding responses. All of
them can be retrieved as expectations (called recorded expectations) in Java code or JSON, which makes a recording easy
to replay — and, because it is code or JSON, easy to edit when an API changes, so nothing needs re-recording.

The fastest way to record from a real upstream is a single retrieve call with the `forwardUnmatchedTo` parameter, which
forwards and records every request no expectation matches:

```bash
# 1. point mock-server at the upstream (this call arms recording)
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java&forwardUnmatchedTo=https://api.example.com"

# 2. run your application / tests against http://localhost:1080 so real traffic is recorded

# 3. retrieve the recording as ready-to-use code (or JSON)
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=java"
```

[Record and replay](record-and-replay.md) has the rest: consolidating a recording into reusable mocks, response
sequences, promoting a recording to active mocks, exporting it as client code or HAR, persisting it, and every way to
retrieve recorded requests, responses and expectations.

## 3. Verify requests

mock-server verifies the requests and responses it has received, both proxied requests and requests that matched an
expectation. Because it records the response the upstream returned, in proxy mode you can verify that your system made
the expected calls and that the dependency replied as expected. A verification is a request matcher and the number of
times it should have matched, a response matcher (optionally with a request matcher), or a sequence of either; for
example:

<!-- example-setup
curl -s -o /dev/null http://localhost:1080/some/path
curl -s -o /dev/null http://localhost:1080/some/path
-->

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .verify(
        request()
            .withPath("/some/path"),
        VerificationTimes.atLeast(2)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080)
  .verify(
    {
      'path': '/some/path'
    }, 2)
  .then(
    function () {
      console.log("request found at least 2 times");
    },
    function (error) {
      console.log(error);
    }
  );
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import HttpRequest, VerificationTimes

client = MockServerClient("localhost", 1080)
client.verify(
    HttpRequest(path="/some/path"),
    VerificationTimes.at_least(2)
)
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.verify(
    MockServer::HttpRequest.new(path: '/some/path'),
    times: MockServer::VerificationTimes.at_least(2)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
err := client.Verify(
    mockserver.Request().Path("/some/path"),
    mockserver.AtLeast(2),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.Verify(
    HttpRequest.Request().WithPath("/some/path"),
    VerificationTimes.AtLeastTimes(2)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, VerificationTimes};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.verify(
    HttpRequest::new().path("/some/path"),
    VerificationTimes::at_least(2),
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\VerificationTimes;

$client = new MockServerClient('localhost', 1080);
$client->verify(
    HttpRequest::request()->path('/some/path'),
    VerificationTimes::atLeast(2)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/verify" -d '{
    "httpRequest": {
        "path": "/some/path"
    },
    "times": {
        "atLeast": 2
    }
}'
```

<!-- /tabs -->

[Verifying proxied requests](proxy-verification.md) explains how verification works and verifies proxied responses by
status, headers and body; [Verification](verification.md) holds every example.

## Next steps and related

- [Record and replay](record-and-replay.md) — turn captured traffic into reusable mock expectations for offline,
  deterministic testing.
- [Debugging proxied traffic](debugging-proxied-traffic.md) — inspect and export recorded requests and responses (JSON,
  HAR, cURL) in the dashboard or through the API.
- [Network latency](network-latency.md) — capture per-request timing breakdowns and latency percentiles to find where
  the time goes.
- [Isolating a single service](isolating-single-service.md) — use mock-server as a reverse proxy to route one service to
  a local debug instance while forwarding the rest to the real environment.

---

*Derived from MockServer's documentation, [Getting Started Proxying](https://www.mock-server.com/proxy/getting_started.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
