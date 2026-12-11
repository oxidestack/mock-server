# Errors and broken connections

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/error-actions.md) · [中文](../i18n/zh/guide/error-actions.md) · [Español](../i18n/es/guide/error-actions.md)
<!-- languages:end -->

An error action, `httpError`, answers a matched request with something other than a valid response: a closed
connection, a TCP reset, a reset HTTP/2 or HTTP/3 stream, or bytes that are not HTTP. Use it to test that the code
under test copes with a dependency that fails below the level of status codes: its retries, timeouts and error
messages. For error statuses (`500`, `503`) use an ordinary [response](response-actions.md); for failures across a
whole service, [Chaos testing](chaos-testing.md).

The examples break the inventory service of [Getting started](getting-started.md), `GET /inventory/42`.

## Close the connection

`dropConnection` closes the connection without answering. The client sees the connection end with no response:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpError.error;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/inventory/42"))
    .error(error().withDropConnection(true));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ path: '/inventory/42' })
  .error({ dropConnection: true });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpError

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/inventory/42")
).error(
    HttpError(drop_connection=True)
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpError": { "dropConnection": true }
}'
```

<!-- /tabs -->

```bash
curl -sS http://localhost:1080/inventory/42 || echo "curl failed with exit code $?"
```

```text
curl: (52) Empty reply from server
```

Add a `delay`, fixed or [drawn from a distribution](response-actions.md#random-delays), to hold the connection open
first, as a service that hangs and then gives up would. A client whose timeout is shorter gives up before the close:

```json expectation
{
  "httpRequest": { "path": "/inventory/7" },
  "httpError": { "dropConnection": true, "delay": { "timeUnit": "SECONDS", "value": 5 } }
}
```

## Reset the connection

`resetConnection` answers with a TCP reset, as a crashed server or an aborting load balancer does. The client sees
"connection reset by peer" (`ECONNRESET`) rather than the end of the stream:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/9" },
  "httpError": { "resetConnection": true }
}'
curl -sS http://localhost:1080/inventory/9 || echo "curl failed with exit code $?"
```

```text
curl: (56) Recv failure: Connection reset by peer
```

| Over | What happens |
| --- | --- |
| HTTP/1.1, with or without TLS | the connection is reset, with no TLS close message first |
| HTTP/2 | the whole TCP connection is reset, so the other requests on it fail too; to fail one request only, use [`streamError`](#reset-one-http2-or-http3-stream) |
| HTTP/3 | QUIC runs over UDP, which has no reset: the QUIC connection is closed at once with `H3_INTERNAL_ERROR` |
| the server's proxy (an HTTPS `CONNECT` tunnel or SOCKS) | the client's own connection to the server is reset |

`resetConnection` wins over `streamError` and `dropConnection`. `responseBytes` set beside it are written first, but
the reset discards what the client has not yet read, so they may never arrive. A WireMock `CONNECTION_RESET_BY_PEER`
fault [imports](importing-expectations.md) as `resetConnection`.

## Send bytes that are not a response

`responseBytes`, in base64, are written to the connection as they are, in place of a response: a truncated response,
a malformed status line, random bytes. This one promises 100 bytes of body and sends 4, then closes the connection:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpError": {
    "responseBytes": "SFRUUC8xLjEgMjAwIE9LDQpDb250ZW50LUxlbmd0aDogMTAwDQoNCjQyLDM=",
    "dropConnection": true
  }
}'
curl -sS http://localhost:1080/inventory/export || echo "curl failed with exit code $?"
```

```text
42,3
curl: (18) transfer closed with 96 bytes remaining to read
```

Without `dropConnection` the connection stays open after the bytes and closes later as any idle connection does; a
later request on it is answered as usual. A client that reaches the server through its `CONNECT` or SOCKS proxy gets
the same bytes. Raw bytes go over HTTP/1.1 only: a request over HTTP/2 gets none, and its stream is left without an
answer, or, with `dropConnection`, that stream alone is reset.

## Reset one HTTP/2 or HTTP/3 stream

`streamError` resets only the matched request's stream, with the error code given: an HTTP/2 `RST_STREAM`, or an
HTTP/3 `RESET_STREAM`. Other requests on the same connection carry on. Over HTTP/1.1, which has no streams, the
connection is closed instead, as with `dropConnection`. `streamError` wins over `dropConnection`.

```json expectation
{
  "httpRequest": { "path": "/inventory/42/history" },
  "httpError": { "streamError": 7 }
}
```

| Protocol | Name | Code |
| --- | --- | --- |
| HTTP/2 | `NO_ERROR` | 0 |
| HTTP/2 | `PROTOCOL_ERROR` | 1 |
| HTTP/2 | `INTERNAL_ERROR` | 2 |
| HTTP/2 | `REFUSED_STREAM` | 7 |
| HTTP/2 | `CANCEL` | 8 |
| HTTP/2 | `ENHANCE_YOUR_CALM` | 11 |
| HTTP/2 | `HTTP_1_1_REQUIRED` | 13 |
| HTTP/3 | `H3_INTERNAL_ERROR` | 258 (`0x102`) |
| HTTP/3 | `H3_REQUEST_REJECTED` | 267 (`0x10b`) |
| HTTP/3 | `H3_REQUEST_CANCELLED` | 268 (`0x10c`) |

## Answer before the upload ends

To answer, and close the connection, while the client is still sending its body, as a server rejecting a large upload
does, set `respondBeforeBody` on the request matcher and answer with a response or an error
([Request matchers](request-matchers.md#answer-before-the-body-arrives)).

## Reference

| Field of `httpError` | What it does |
| --- | --- |
| `dropConnection` | close the connection (or, over HTTP/2 with `responseBytes`, reset the stream) |
| `resetConnection` | reset the TCP connection; wins over the others |
| `responseBytes` | base64 bytes written in place of a response; HTTP/1.1 only |
| `streamError` | reset the request's HTTP/2 or HTTP/3 stream with this code; wins over `dropConnection` |
| `delay` | wait before doing any of it |

In Java: `error().withDropConnection(true)`, `.withResetConnection(true)`, `.withResponseBytes(bytes)`,
`.withStreamError(code)`, `.withDelay(...)`; in Python `HttpError(drop_connection=..., reset_connection=...,
response_bytes=..., stream_error=..., delay=...)`.
