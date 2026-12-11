# Interactive breakpoints

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/interactive-breakpoints.md) · [中文](../i18n/zh/guide/interactive-breakpoints.md) · [Español](../i18n/es/guide/interactive-breakpoints.md)
<!-- languages:end -->

A breakpoint holds an exchange in the middle: the request before it is answered or forwarded, the response before it
is written, or a single frame of a stream. Your test code or the dashboard sees it, then lets it go on unchanged,
changes it, or ends it. Use it to see what an integration really sends, to turn a good answer into a failure at the
moment you choose, or to step through a stream frame by frame.

The examples follow a web shop whose code reads `GET /orders/7`, mocked or forwarded to the orders service:

```mermaid
sequenceDiagram
    accTitle: A breakpoint pauses a response until your code decides
    accDescr: Your test registers a breakpoint over the callback WebSocket; when the web shop's request matches, mock-server holds the response and sends it to your test, which returns the response to write.
    participant T as Your test
    participant M as mock-server
    participant W as Web shop
    T->>M: open the callback WebSocket, get a clientId
    T->>M: PUT /mockserver/breakpoint/matcher, GET /orders/.*, RESPONSE
    W->>M: GET /orders/7
    Note over M: the response is held
    M->>T: the request and the response
    T-->>M: the response to write, status changed to 503
    M-->>W: 503
```

Breakpoints are off until one is registered, and cost nothing while none is.

## Pause a response and change it

A client registers a breakpoint with a request matcher and a handler for each phase it pauses. It opens the callback
WebSocket on its first breakpoint and keeps it for the rest; each handler runs when the server holds an exchange that
matches. Here every order response is turned into a `503`, to see how the web shop copes:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

String breakpointId = mockServer.addBreakpoint(
    request().withMethod("GET").withPath("/orders/.*"),
    request -> request,                                               // REQUEST: go on unchanged
    (request, response) -> response.withStatusCode(503).withBody("")  // RESPONSE: write this instead
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

const breakpointId = await mockServer.addRequestAndResponseBreakpoint(
  { method: 'GET', path: '/orders/.*' },
  (request) => request,
  (request, response) => ({ ...response, statusCode: 503, body: '' }),
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

mock_server = MockServerClient("localhost", 1080)

def fail(request, response):
    response.status_code = 503
    response.body = ""
    return response

breakpoint_id = mock_server.add_request_and_response_breakpoint(
    HttpRequest(method="GET", path="/orders/.*"),
    lambda request: request,
    fail,
)
```

**REST API**

```bash status=201
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST", "RESPONSE"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

The REST call registers the breakpoint, and the server answers `201` with its `id`:

```json
{
  "id" : "393b38c0-64b5-450d-a79c-88658861d9fb",
  "phases" : [ "REQUEST", "RESPONSE" ],
  "clientId" : "web-shop-debugger"
}
```

Deciding on a held exchange, though, happens only over the callback WebSocket, so `clientId` must name a connected
WebSocket client, a language client or the dashboard; the clients fill it in themselves. A breakpoint whose client is
not connected pauses nothing: the request goes on at once.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/orders/7" },
  "httpResponse": { "body": "{\"id\": 7, \"status\": \"shipped\"}" }
}'
curl -s http://localhost:1080/orders/7
```

What a handler returns decides what happens:

| Phase | Return | Effect |
| --- | --- | --- |
| `REQUEST` | the request, as it is | it is answered or forwarded unchanged |
| `REQUEST` | a changed request | the changed one is answered or forwarded: a header added, a body rewritten |
| `REQUEST` | a response | that response is written as it is, and the request goes no further |
| `RESPONSE` | the response, as it is or changed | that response is written |

The handler's request carries the id of the breakpoint that matched in the header `X-MockServer-BreakpointId`, so one
client with several breakpoints can tell them apart.

### Which exchanges stop

The matcher takes every field of an expectation's request matcher: method, path (a regular expression), headers, query
parameters, body ([Creating expectations](creating-expectations.md)). The `REQUEST` and `RESPONSE` phases pause
exchanges that are forwarded or proxied, answered by a matched expectation (`httpResponse`, `httpResponseTemplate`,
`httpResponseClassCallback`), or answered `404` because nothing matched. A `RESPONSE` breakpoint holds a response
written in one piece; a streamed response is held frame by frame instead ([Step through a stream](#step-through-a-stream)).

## Pause only the exchange you want

By default a breakpoint pauses every exchange it matches. Two kinds of condition narrow it, set on the matcher.

**Skip the first hits.** `skipCount` lets that many matches pass before the breakpoint starts to pause, for the third
retry or the tenth call of a loop. Each breakpoint counts its own hits:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "method": "GET", "path": "/orders/.*" },
  "phases": ["REQUEST"],
  "clientId": "web-shop-debugger",
  "skipCount": 2
}'
```

**Only certain responses.** On the `RESPONSE` phase, `responseStatusCodeMin` and `responseStatusCodeMax` (inclusive,
either may be left out) and `responseBodyContains` (a regular expression) pause only the responses that meet every
condition set. They have no effect on other phases, as no response exists yet there. To stop on server errors only:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500
}'
```

The clients register these conditions through the REST call or the dashboard. A registration the server cannot use is
refused with `400` and the reason:

```bash status=400
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/.*" },
  "phases": ["RESPONSE"],
  "clientId": "web-shop-debugger",
  "responseStatusCodeMin": 500,
  "responseStatusCodeMax": 400
}'
```

```text
{"error":"'responseStatusCodeMin' must not be greater than 'responseStatusCodeMax'"}
```

The other refusals are a missing `clientId`, a negative `skipCount`, a `responseBodyContains` that is not a valid
regular expression, and a phase that does not exist (the message lists the four that do).

## Step through a stream

Two more phases hold streams one frame at a time:

| Phase | Holds |
| --- | --- |
| `RESPONSE_STREAM` | each frame the server sends: an SSE event, an HTTP/1.1 chunk, a gRPC server-streaming message, a WebSocket or GraphQL subscription message |
| `INBOUND_STREAM` | each frame the client sends on a two-way connection: WebSocket, GraphQL subscription, gRPC bidirectional over HTTP/2 and HTTP/3 |

They cover forwarded streams and streams the server generates from expectations. A stream handler returns one of
five actions for each frame:

| Action | Effect |
| --- | --- |
| `CONTINUE` | the frame goes on unchanged |
| `MODIFY` | the `body` given goes instead of the frame |
| `DROP` | the frame is discarded; the other side never sees it |
| `INJECT` | the frame goes on, followed by an extra frame with the `body` given |
| `CLOSE` | the stream ends at this frame, and the frames still held are dropped |

<!-- tabs -->

**Java**

```java
import java.util.EnumSet;
import org.mockserver.mock.breakpoint.BreakpointPhase;
import org.mockserver.serialization.model.StreamFrameDecisionDTO;

String streamBreakpointId = mockServer.addBreakpoint(
    request().withPath("/orders/7/events"),
    EnumSet.of(BreakpointPhase.RESPONSE_STREAM),
    frame -> new StreamFrameDecisionDTO()
        .setCorrelationId(frame.getCorrelationId())
        .setAction("DROP")
);
```

**JavaScript**

```javascript
const streamBreakpointId = await mockServer.addBreakpoint(
  { path: '/orders/7/events' },
  ['RESPONSE_STREAM'],
  null,
  null,
  (frame) => ({ action: 'DROP' }),
);
```

**Python**

```python
stream_breakpoint_id = mock_server.add_breakpoint(
    HttpRequest(path="/orders/7/events"),
    ["RESPONSE_STREAM"],
    stream_frame_handler=lambda frame: {"action": "DROP"},
)
```

**REST API**

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/breakpoint/matcher -d '{
  "httpRequest": { "path": "/orders/7/events" },
  "phases": ["RESPONSE_STREAM"],
  "clientId": "web-shop-debugger"
}'
```

<!-- /tabs -->

Frames arrive and leave in stream order: a decision on one frame takes effect once the frame before it is decided.
When an SSE or chunked stream ends while a frame is held, the end waits for that frame's decision, so the client still
gets it. When a stream fails, or its client goes away, the frames still held are dropped. For gRPC, the bytes of a
`MODIFY` or `INJECT` must be a whole gRPC frame (a 1-byte compressed flag, a 4-byte big-endian length, the message):
the server passes them on as they are.

## From the dashboard

The dashboard's **Breakpoints** panel does all of this without code ([Dashboard](dashboard.md)). It is a callback
WebSocket client like the others, with its own `clientId`, and shows whether it is connected (green), reconnecting
(yellow) or disconnected (red); it reconnects by itself, waiting longer after each failure.

- **Matchers** registers a breakpoint from a method, a path pattern, the phases, a **Skip count** and a **Min status**
  and **Max status** range, and lists, removes and clears breakpoints. Its scope box takes the Traffic search's
  operators (`method:POST path:/orders/* status:>=500`); **Apply scope** fills the form from it, and a `status:`
  operator sets the phase to response only, as a status exists only once there is a response.
- **Live Exchanges** shows each held request or response as it arrives, with **Continue**, **Modify** (edit it as JSON)
  and, on a request, **Abort**, which answers the web shop `503` without going further.
- **Live Streams** shows each held frame with its direction, stream, sequence number and a decoded preview, with
  **Continue**, **Modify**, **Drop**, **Inject** and **Close**.

## How decisions travel

Every client, and the dashboard, connects once to the callback WebSocket `/_mockserver_callback_websocket`, the one
object callbacks use, and is given a `clientId`. A breakpoint belongs to the client that registered it, and its held
exchanges go to that client only, so several clients can debug side by side. A held request or response is sent to
the client as the request (with the response, on the `RESPONSE` phase), and the client answers with a request or a
response, as in the table [above](#pause-a-response-and-change-it).

A held frame is sent as a `PausedStreamFrameDTO`:

| Field | Meaning |
| --- | --- |
| `correlationId` | unique to this frame; the answer repeats it |
| `streamId` | the same for every frame of one stream or connection |
| `sequenceNumber` | the frame's place in its stream, from `0` |
| `direction` | `OUTBOUND` (to the client) or `INBOUND` (from it) |
| `phase` | `RESPONSE_STREAM` or `INBOUND_STREAM` |
| `body` | the frame's bytes in Base64 (RFC 4648, no line breaks): gRPC frames length-prefixed, WebSocket text or binary, SSE UTF-8 text |
| `requestMethod`, `requestPath` | the request that opened the stream, when known |
| `breakpointId` | the breakpoint that matched |

The client answers with a `StreamFrameDecisionDTO`: the same `correlationId`, an `action` from the five above, and a
Base64 `body` for `MODIFY` and `INJECT`.

### When the server lets a held item go

A client can ask to be told when the server ends a hold without its decision: it names the `breakpointReleased`
capability when it opens the WebSocket, in an `X-MockServer-Capabilities` header or a `capabilities` query parameter
(`/_mockserver_callback_websocket?capabilities=breakpointReleased`), among other comma-separated names. The server then
sends it a `BreakpointReleasedDTO` for each such item:

| Field | Meaning |
| --- | --- |
| `correlationId` | the held request, response or frame it is about |
| `reason` | `TIMEOUT`: no decision came within `breakpointTimeoutMillis`, and the item went on unchanged; `STREAM_ENDED`: the stream a held frame belonged to ended, and the frame was dropped |
| `message` | the same in words, such as `The paused request was not resolved within the breakpoint timeout (1000 ms), so MockServer continued it unchanged.` |

A decision the client sends afterwards for that `correlationId` is ignored. A client that did not name the capability
is sent nothing, and the item stays on offer there.

## Limits

- **Time.** An exchange or frame no one decides on within `breakpointTimeoutMillis` (default 30 seconds) goes on
  unchanged, and a decision sent for it later is ignored. A client that asked is told so
  ([When the server lets a held item go](#when-the-server-lets-a-held-item-go)).
- **How many.** At most `breakpointMaxHeld` (default `50`) exchanges and frames are held at once, across all phases;
  past that, new matches go on without pausing.
- **Disconnects.** When a client's WebSocket closes, the server removes its breakpoints and lets everything held for
  it go on.
- **Threads.** Holding an exchange blocks no thread of the server; other traffic is served as usual.
- **Lifetime.** A breakpoint lasts until it is removed, its client disconnects, or the server is reset.
- **PHP.** The PHP client has no breakpoints: it has no WebSocket to receive held exchanges on.

## Reference

| Endpoint | Body | Answers |
| --- | --- | --- |
| `PUT /mockserver/breakpoint/matcher` | `httpRequest`, `phases`, `clientId`, and optionally `skipCount`, `responseStatusCodeMin`, `responseStatusCodeMax`, `responseBodyContains` | `201` with the breakpoint and its `id`; `400` with the reason |
| `GET` or `PUT /mockserver/breakpoint/matchers` | none | `200`, `{"matchers": [...]}`, each with the fields it was registered with |
| `PUT /mockserver/breakpoint/matcher/remove` | `{"id": "..."}` | `200`, `{"status": "removed", "id": "..."}`; `404` for an unknown id |
| `PUT /mockserver/breakpoint/matcher/clear` | none | `200`, `{"status": "cleared", "count": 4}`, the number removed |

List and clear the breakpoints registered on this page:

```bash
curl -s http://localhost:1080/mockserver/breakpoint/matchers
curl -s -X PUT http://localhost:1080/mockserver/breakpoint/matcher/clear
```

The clients have `listBreakpointMatchers()`, `removeBreakpointMatcher(id)` and `clearBreakpointMatchers()`
(`list_breakpoint_matchers` and so on in Python and Ruby).

| Property | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `breakpointTimeoutMillis` | `MOCKSERVER_BREAKPOINT_TIMEOUT_MILLIS` | `30000` | How long an exchange or frame waits for a decision before it goes on unchanged. |
| `breakpointMaxHeld` | `MOCKSERVER_BREAKPOINT_MAX_HELD` | `50` | How many exchanges and frames may be held at once. |

## Where to go next

| To | Read |
| --- | --- |
| see every request and response as it passes | [Dashboard](dashboard.md) |
| answer requests from your own code every time, not only while debugging | [Creating expectations](creating-expectations.md) |
| make failures happen at random or by rule | [Chaos testing](chaos-testing.md) |
