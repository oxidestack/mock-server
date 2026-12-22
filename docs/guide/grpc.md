# Mocking gRPC

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/grpc.md) · [中文](../i18n/zh/guide/grpc.md) · [Español](../i18n/es/guide/grpc.md)
<!-- languages:end -->

mock-server answers gRPC calls on its usual port, from expectations written in JSON. Give it your service's proto
descriptors, and it turns each call's protobuf message into JSON, matches it like any HTTP request, and encodes the
JSON you answer with back into protobuf. Unary calls, server streaming, client streaming and bidirectional streaming
all work, along with the health check, server reflection and gRPC-Web that real gRPC servers offer.

```mermaid
sequenceDiagram
    accTitle: How mock-server answers a gRPC call
    accDescr: The client sends a protobuf message; mock-server decodes it to JSON with the loaded descriptor, matches an expectation, and encodes the JSON answer back to protobuf.
    participant C as gRPC client
    participant M as mock-server
    participant E as Expectations
    C->>M: POST /inventory.v1.InventoryService/GetStock, protobuf
    M->>M: decode with the descriptor: {"sku": "42"}
    M->>E: match path, headers, JSON body
    E-->>M: {"sku": "42", "inStock": 3}
    M-->>C: protobuf message, then trailer grpc-status 0
```

The examples on this page mock an inventory service. The code under test calls `GetStock` to read the stock of an item,
and `WatchStock` to follow it:

```proto
syntax = "proto3";
package inventory.v1;

service InventoryService {
  rpc GetStock (StockRequest) returns (StockLevel);
  rpc WatchStock (StockRequest) returns (stream StockLevel);
  rpc RecordCounts (stream Count) returns (CountSummary);
  rpc Reconcile (stream Count) returns (stream StockLevel);
}

message StockRequest { string sku = 1; }
message StockLevel { string sku = 1; int32 in_stock = 2; }
message Count { string sku = 1; int32 counted = 2; }
message CountSummary { int32 skus = 1; }
```

## Load your service's descriptors

The server needs the compiled descriptors of the services it mocks. Compile the proto file into a descriptor set with
`protoc`; `--include_imports` puts the files it imports into the same set:

```sh
protoc --include_imports --descriptor_set_out=inventory.dsc inventory.proto
```

<!-- example-setup
printf '%s' 'Cv0DCg9pbnZlbnRvcnkucHJvdG8SDGludmVudG9yeS52MSIgCgxTdG9ja1JlcXVlc3QSEAoDc2t1GAEgASgJUgNza3UiOQoKU3RvY2tMZXZlbBIQCgNza3UYASABKAlSA3NrdRIZCghpbl9zdG9jaxgCIAEoBVIHaW5TdG9jayIzCgVDb3VudBIQCgNza3UYASABKAlSA3NrdRIYCgdjb3VudGVkGAIgASgFUgdjb3VudGVkIiIKDENvdW50U3VtbWFyeRISCgRza3VzGAEgASgFUgRza3VzMp0CChBJbnZlbnRvcnlTZXJ2aWNlEkAKCEdldFN0b2NrEhouaW52ZW50b3J5LnYxLlN0b2NrUmVxdWVzdBoYLmludmVudG9yeS52MS5TdG9ja0xldmVsEkQKCldhdGNoU3RvY2sSGi5pbnZlbnRvcnkudjEuU3RvY2tSZXF1ZXN0GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwwARJBCgxSZWNvcmRDb3VudHMSEy5pbnZlbnRvcnkudjEuQ291bnQaGi5pbnZlbnRvcnkudjEuQ291bnRTdW1tYXJ5KAESPgoJUmVjb25jaWxlEhMuaW52ZW50b3J5LnYxLkNvdW50GhguaW52ZW50b3J5LnYxLlN0b2NrTGV2ZWwoATABYgZwcm90bzM=' | base64 -d > inventory.dsc
-->

Then give the descriptor set to the server, in one of three ways. The first is to **upload it** to the running
server, which suits tests that start one server for the whole suite:

<!-- tabs -->

**Java**

```java
import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.uploadGrpcDescriptor(Files.readAllBytes(Path.of("inventory.dsc")));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.uploadGrpcDescriptor(fs.readFileSync('inventory.dsc'));
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

with open("inventory.dsc", "rb") as f:
    mock_server.upload_grpc_descriptor(f.read())
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/grpc/descriptors --data-binary @inventory.dsc
```

<!-- /tabs -->

The server answers `201` with `{"status":"loaded"}`, or `400` when the body is empty. The other two ways load
descriptors when the server starts:

- **Load a directory at start-up**: `grpcDescriptorDirectory` names a directory whose `.dsc` and `.desc` files the
  server reads when it starts. With the image, mount the directory:

  ```sh
  docker run --rm -p 1080:1080 \
    -v "$(pwd)/descriptors:/descriptors" \
    -e MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/descriptors \
    quay.io/oxidestack/mock-server:9.4.0
  ```

- **Compile proto files at start-up**: `grpcProtoDirectory` names a directory of `.proto` files, which the server
  compiles with `protoc` when it starts. `protoc` must be on the `PATH`, or named by `grpcProtocPath`. The image has
  no `protoc`: with it, load compiled descriptor sets, or mount a statically linked `protoc` and name it with
  `MOCKSERVER_GRPC_PROTOC_PATH`.

Ask the server which services it knows. Each method is listed with its message types and whether it streams:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/services
```

```text
[ {
  "name" : "inventory.v1.InventoryService",
  "methods" : [ {
    "name" : "GetStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : false
  }, {
    "name" : "WatchStock",
    "inputType" : "inventory.v1.StockRequest",
    "outputType" : "inventory.v1.StockLevel",
    "clientStreaming" : false,
    "serverStreaming" : true
  }, ...
```

`PUT /mockserver/grpc/clear` removes every loaded descriptor, whichever way it was loaded. The clients have the same
calls: `retrieveGrpcServices()` and `clearGrpcDescriptors()` in Java and JavaScript, `retrieve_grpc_services()` and
`clear_grpc_descriptors()` in Python.

## Answer a unary call

A gRPC call arrives as a `POST` to `/<package>.<Service>/<Method>`, and its message becomes a JSON body, with the field
names of the proto's JSON mapping (`in_stock` is `inStock`). Match on the path and the body, and answer with the JSON
of the response message:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  httpResponse: {
    body: JSON.stringify({ sku: '42', inStock: 3 }),
  },
});
```

**Python**

```python
from mockserver import Body, HttpRequest, HttpResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "42"}),
    )
).respond(
    HttpResponse(body='{"sku": "42", "inStock": 3}')
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

<!-- /tabs -->

With `grpcurl`, which needs no proto file because it asks the server through [reflection](#server-reflection), the
call is:

```sh nocheck
grpcurl -plaintext -d '{"sku": "42"}' localhost:1080 inventory.v1.InventoryService/GetStock
```

The response's status defaults to `OK`: the server sends `grpc-status: 0` as a trailer, after the message; the
response headers are `content-type: application/grpc` and `grpc-accept-encoding`. A JSON body matcher compares as
it does for HTTP: a request
message with more fields than the matcher still matches ([Creating expectations](creating-expectations.md)).

The server also adds headers to the request it matches, so you can match on them instead of the path:

| Header | Value |
| --- | --- |
| `x-grpc-service` | the full service name, `inventory.v1.InventoryService` |
| `x-grpc-method` | the method, `GetStock` |
| `x-grpc-original-content-type` | the call's content type, `application/grpc` |
| `x-grpc-client-streaming` | `true`, on a client-streaming call |

Metadata the client sends, such as `x-tenant-id`, is an ordinary request header: match on it as on any header.

### Let the server make up the message

A matched expectation that answers `OK` with no body gets a message built from the response type in the descriptor:
strings are `"string"`, numbers `0`, booleans `true`, an enum its first value, a repeated field one element, a nested
message is built the same way, and well-known types such as `google.protobuf.Timestamp` get a valid value. Use it when
the test needs a well-formed answer and does not care what is in it; a body you give is always sent as it is.

A response body that is a JSON array is sent as one message per element, and `[]` as no message at all: the call ends
with its status and an empty body. That holds for a unary method too, so a mock can answer a server-streaming call with
zero, one or many messages. A response whose type is `google.protobuf.Value` or `google.protobuf.ListValue` is itself
written as a JSON array, so its body is always one message.

## Return an error

Set the gRPC status as a response header: `grpc-status` with the number, or `grpc-status-name` with the name, and
optionally `grpc-message`. The server moves both into the trailer. This answers `NOT_FOUND` for an item the warehouse
does not stock:

<!-- tabs -->

**Java**

```java
mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/GetStock")
            .withBody(json("{\"sku\": \"999\"}"))
    )
    .respond(
        response()
            .withHeader("grpc-status-name", "NOT_FOUND")
            .withHeader("grpc-message", "no item 999")
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: {
    path: '/inventory.v1.InventoryService/GetStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '999' }) },
  },
  httpResponse: {
    headers: { 'grpc-status-name': ['NOT_FOUND'], 'grpc-message': ['no item 999'] },
  },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/GetStock",
        body=Body.json({"sku": "999"}),
    )
).respond(
    HttpResponse(headers={"grpc-status-name": ["NOT_FOUND"], "grpc-message": ["no item 999"]})
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"999\"}" }
  },
  "httpResponse": {
    "headers": {
      "grpc-status-name": ["NOT_FOUND"],
      "grpc-message": ["no item 999"]
    }
  }
}'
```

<!-- /tabs -->

Write `grpc-message` as plain text: the server percent-encodes it on the wire, so accents, other scripts, newlines and
`%` reach the client as written.

An answer with an HTTP status outside `2xx` and no `grpc-status` of its own is sent as a gRPC error, and its body is
dropped, since it is not a message of the method's type:

| HTTP status | gRPC status |
| --- | --- |
| `400` | `INTERNAL` (13) |
| `401` | `UNAUTHENTICATED` (16) |
| `403` | `PERMISSION_DENIED` (7) |
| `404` | `UNIMPLEMENTED` (12) |
| `429`, `502`, `503`, `504` | `UNAVAILABLE` (14) |
| any other | `UNKNOWN` (2) |

The `grpc-message` names the HTTP status, for example `MockServer returned HTTP 503`. A `grpc-status` you set always
wins over the HTTP status.

A call that no expectation matches gets the server's `404`, so it fails with `UNIMPLEMENTED` and the message
`MockServer returned HTTP 404 Not Found`: a misspelt method or a descriptor that does not fit your expectations shows
up as an error in the client, never as an answer made up for it.

The gRPC status codes, for reference: `OK` 0, `CANCELLED` 1, `UNKNOWN` 2, `INVALID_ARGUMENT` 3, `DEADLINE_EXCEEDED` 4,
`NOT_FOUND` 5, `ALREADY_EXISTS` 6, `PERMISSION_DENIED` 7, `RESOURCE_EXHAUSTED` 8, `FAILED_PRECONDITION` 9, `ABORTED`
10, `OUT_OF_RANGE` 11, `UNIMPLEMENTED` 12, `INTERNAL` 13, `UNAVAILABLE` 14, `DATA_LOSS` 15, `UNAUTHENTICATED` 16.

### Deadlines and limits

- **Deadlines.** A client's deadline arrives as the `grpc-timeout` header. When it passes before the server has
  written the response, for example because the expectation has a longer `delay`, the call ends with
  `DEADLINE_EXCEEDED` and the message `deadline exceeded after 300ms`, and the late response is dropped. In a stream,
  the server stops at the deadline and sends no further messages. `grpc-timeout` is also a header you can match on.
- **Message size.** A request message larger than `maxGrpcMessageSize`, 4 MiB by default, fails with
  `RESOURCE_EXHAUSTED` and a message such as `gRPC message size 6 exceeds maximum allowed 4`.
- **Compression.** The server reads `identity` and `gzip`. A message compressed with anything else fails with
  `UNIMPLEMENTED`, and the response carries `grpc-accept-encoding: identity, gzip`.

## Stream responses

For a server-streaming method, answer with a `grpcStreamResponse`: the messages in order, each with an optional
delay, and the status to end with. This one sends the stock of item 42 now and again 200 milliseconds later:

<!-- tabs -->

**Java**

```java
import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static org.mockserver.model.Delay.delay;
import static org.mockserver.model.GrpcStreamResponse.grpcStreamResponse;

mockServer
    .when(
        request()
            .withPath("/inventory.v1.InventoryService/WatchStock")
            .withBody(json("{\"sku\": \"42\"}"))
    )
    .respondWithGrpcStream(
        grpcStreamResponse()
            .withStatusName("OK")
            .withMessage("{\"sku\": \"42\", \"inStock\": 3}")
            .withMessage("{\"sku\": \"42\", \"inStock\": 2}", delay(MILLISECONDS, 200))
    );
```

**JavaScript**

```javascript
await mockServer.respondWithGrpcStream(
  {
    path: '/inventory.v1.InventoryService/WatchStock',
    body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
  },
  {
    statusName: 'OK',
    messages: [
      { json: JSON.stringify({ sku: '42', inStock: 3 }) },
      { json: JSON.stringify({ sku: '42', inStock: 2 }), delay: { timeUnit: 'MILLISECONDS', value: 200 } },
    ],
  },
  { unlimited: true },
);
```

**Python**

```python
from mockserver import Delay, GrpcStreamMessage, GrpcStreamResponse

mock_server.when(
    HttpRequest(
        path="/inventory.v1.InventoryService/WatchStock",
        body=Body.json({"sku": "42"}),
    )
).respond_with_grpc_stream(
    GrpcStreamResponse(
        status_name="OK",
        messages=[
            GrpcStreamMessage(json='{"sku": "42", "inStock": 3}'),
            GrpcStreamMessage(json='{"sku": "42", "inStock": 2}', delay=Delay(value=200)),
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/WatchStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      { "json": "{\"sku\": \"42\", \"inStock\": 3}" },
      { "json": "{\"sku\": \"42\", \"inStock\": 2}",
        "delay": { "timeUnit": "MILLISECONDS", "value": 200 } }
    ]
  }
}'
```

<!-- /tabs -->

The Node client's `respondWith…` methods answer once unless given a `times`, hence the `{ unlimited: true }`.

To end a stream with an error after some messages, set `statusName` to the code's name and `statusMessage` to the
text: `"statusName": "UNAVAILABLE", "statusMessage": "warehouse offline"` sends the messages, then that status. A
message can be a [response template](response-templates.md): with `"templateType": "VELOCITY"` or `"MUSTACHE"`, its
`json` is rendered against the request first, so `"$!jsonPath.find('$.sku')"` echoes the requested item. A
`grpcStreamResponse` also takes response `headers`, a `delay` before the first message, and `closeConnection`.

## Receive a stream from the client

A client-streaming call is matched once the client has sent all its messages. The request body is then a JSON array
of them, and the request carries `x-grpc-client-streaming: true`. `RecordCounts` sends one count per item; this answers
any such call with a summary:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/RecordCounts"
  },
  "httpResponse": {
    "body": "{\"skus\": 2}"
  }
}'
```

The recorded request of a call that counted two items has this body, which a body matcher or a verification can test:

```text
[{
  "sku": "42",
  "counted": 3
},{
  "sku": "7",
  "counted": 5
}]
```

## Talk both ways (bidirectional streaming)

Bidirectional streaming is off until `grpcBidiStreamingEnabled` is `true`. Without it, a `grpcBidiResponse`
expectation answers HTTP `501`, which the client sees as `UNKNOWN`.

A `grpcBidiResponse` answers as the messages arrive, without waiting for the client to finish:

- `messages` are sent as soon as the call opens;
- `rules` are tried in order on each message from the client, and the first whose `matchJson` accepts it sends its
  `responses`. `matchJson` accepts a message equal to it, or one it matches whole as a regular expression, across
  lines; a leading `!` inverts it. The message is the JSON of the decoded message, formatted as in the recorded
  requests (`"sku": "42"`, a space after the colon);
- once the client closes its side, the server ends the call with `statusName`.

`Reconcile` receives counts and answers each count of item 42 with the stock it now records, taken from the count by a
template:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.GrpcBidiResponse.grpcBidiResponse;
import static org.mockserver.model.GrpcBidiRule.grpcBidiRule;
import static org.mockserver.model.GrpcStreamMessage.grpcStreamMessage;
import static org.mockserver.model.HttpTemplate.TemplateType.VELOCITY;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/Reconcile")
    )
    .respondWithGrpcBidi(
        grpcBidiResponse()
            .withStatusName("OK")
            .withRule(
                grpcBidiRule(".*\"sku\": \"42\".*")
                    .withResponse(
                        grpcStreamMessage("{\"sku\": \"42\", \"inStock\": $!jsonPath.find('$.counted')}")
                            .withTemplateType(VELOCITY)
                    )
            )
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/Reconcile' },
  grpcBidiResponse: {
    statusName: 'OK',
    rules: [{
      matchJson: '.*"sku": "42".*',
      responses: [{
        json: '{"sku": "42", "inStock": $!jsonPath.find(\'$.counted\')}',
        templateType: 'VELOCITY',
      }],
    }],
  },
});
```

**Python**

```python
from mockserver import GrpcBidiResponse, GrpcBidiRule

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/Reconcile")
).respond_with_grpc_bidi(
    GrpcBidiResponse(
        status_name="OK",
        rules=[
            GrpcBidiRule(
                match_json='.*"sku": "42".*',
                responses=[
                    GrpcStreamMessage(
                        json="""{"sku": "42", "inStock": $!jsonPath.find('$.counted')}""",
                        template_type="VELOCITY",
                    )
                ],
            )
        ],
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/Reconcile" },
  "grpcBidiResponse": {
    "statusName": "OK",
    "rules": [ {
      "matchJson": ".*\"sku\": \"42\".*",
      "responses": [ {
        "json": "{\"sku\": \"42\", \"inStock\": $!jsonPath.find('\''$.counted'\'')}",
        "templateType": "VELOCITY"
      } ]
    } ]
  }
}'
```

<!-- /tabs -->

A template here is rendered against the client's message, so it can also move a
[scenario](stateful-scenarios.md) on with `$scenario.set(...)`. Templates are opt-in, and `VELOCITY` and `MUSTACHE`
are the engines a bidirectional stream takes.

Every message and every rule's response may have its own `delay`; they are sent in order, each after its delay. A
`delay` on the `grpcBidiResponse` itself holds back the response headers. The call is recorded, and can be verified,
like any other; `times` limits how many calls the expectation answers. A client that goes away without closing its side
frees the expectation.

## Check what the code sent

gRPC calls are recorded as the JSON requests they were matched as, so verifications and retrievals work unchanged.
This verifies that the code under test asked for item 42:

<!-- example-setup
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
-->

<!-- tabs -->

**Java**

```java
import org.mockserver.verify.VerificationTimes;

mockServer.verify(
    request()
        .withPath("/inventory.v1.InventoryService/GetStock")
        .withBody(json("{\"sku\": \"42\"}")),
    VerificationTimes.atLeast(1)
);
```

**JavaScript**

```javascript
await mockServer.verify({
  path: '/inventory.v1.InventoryService/GetStock',
  body: { type: 'JSON', json: JSON.stringify({ sku: '42' }) },
}, 1);
```

**Python**

```python
from mockserver import VerificationTimes

mock_server.verify(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock", body=Body.json({"sku": "42"})),
    VerificationTimes.at_least(1),
)
```

**REST API**

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory.v1.InventoryService/GetStock",
    "body": { "type": "JSON", "json": "{\"sku\": \"42\"}" }
  },
  "times": { "atLeast": 1 }
}'
```

<!-- /tabs -->

## Binary metadata

Metadata whose name ends in `-bin` carries bytes, base64-encoded on the wire. The server passes such values through as
they are: write them base64-encoded, in a matcher and in a response header. The bytes `01 02 03 04` are `AQIDBA==`.
For `-bin` names, `=` padding is ignored when matching, so `AQIDBA==` and `AQIDBA`, which is what clients send, are the
same value. Otherwise a `-bin` value is compared like any header value: without regard to case, so two values that
differ only in case match, though they decode to different bytes.

## Call it from a browser (gRPC-Web)

Calls made with gRPC-Web, the variant browsers use, reach the same expectations with nothing to configure. The server
accepts `application/grpc-web` and `application/grpc-web+proto`, framed as gRPC is, and `application/grpc-web-text`
and `application/grpc-web-text+proto`, whose body is base64, over HTTP/1.1 and HTTP/2. The answer puts the status in a
trailer frame at the end of the body, since a browser cannot read HTTP/2 trailers. A `grpcStreamResponse` is answered
the same way: each message is a frame (base64 on its own for the `-text` types) and the last chunk is the trailer frame.

That makes a unary call easy to send with `curl`. `AAAAAAQKAjQy` is the framed `StockRequest` for item 42, in base64:

```bash
curl -s -X POST http://localhost:1080/inventory.v1.InventoryService/GetStock \
  -H 'content-type: application/grpc-web-text' -d 'AAAAAAQKAjQy'
```

```text
AAAAAAYKAjQyEAOAAAAAEGdycGMtc3RhdHVzOiAwDQo=
```

Decoded, that is the `StockLevel` message, `sku` `42` and `inStock` `3`, then the trailer frame `grpc-status: 0`. The
health check, reflection and gRPC [chaos](chaos-testing.md) work over gRPC-Web too. A server-streaming answer is
the exception: it is written as a plain gRPC stream (`content-type: application/grpc`, the message
frames as they are, the status in HTTP trailers), with no trailer frame and no base64 for the `-text` content types,
whichever gRPC-Web type the request had. A browser cannot read it, so test streams over gRPC.

The Connect protocol (`application/connect+proto`, used by connectrpc) is a different framing, and the server does not
serve it.

## Forward calls to a real server and record them

An expectation that forwards sends a gRPC call on to a real server, and returns its answer; so does a server running as
a [proxy](proxy.md) for calls no expectation matches. The server re-frames the request, sends it over HTTP/2, and
decodes the answer:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpForward.forward;

mockServer
    .when(
        request().withPath("/inventory.v1.InventoryService/GetStock")
    )
    .forward(
        forward()
            .withHost("inventory.example.com")
            .withPort(50051)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory.v1.InventoryService/GetStock' },
  httpForward: { host: 'inventory.example.com', port: 50051 },
});
```

**Python**

```python
from mockserver import HttpForward

mock_server.when(
    HttpRequest(path="/inventory.v1.InventoryService/GetStock")
).forward(
    HttpForward(host="inventory.example.com", port=50051)
)
```

**REST API**

```sh nocheck
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory.v1.InventoryService/GetStock" },
  "httpForward": { "host": "inventory.example.com", "port": 50051 }
}'
```

<!-- /tabs -->

The REST example is not run by the page's check: it would replace the mocked `GetStock` with a forward to a host that
does not exist.

With the descriptor loaded, each forwarded exchange is recorded with its path, status and messages as JSON. Retrieve
the recording as expectations, and load them later to answer without the real server
([Record and replay](record-and-replay.md)):

```sh nocheck
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" \
  -d '{ "path": "/inventory.v1.InventoryService/GetStock" }' > recorded.json
curl -i -X PUT http://localhost:1080/mockserver/expectation -d @recorded.json
```

What forwarding covers:

- unary and client-streaming requests, unary and server-streaming answers; bidirectional streams are not forwarded;
- without a descriptor, the call is still forwarded, but recorded as binary;
- a gRPC call goes to a real server reached over TLS as HTTP/2 with `te: trailers`, with or without a descriptor, so
  the server's `grpc-status` reaches the client in the trailers; a plaintext upstream gets the call over HTTP/1.1,
  which most gRPC servers refuse, and the server logs a warning.
- an `OK` answer with no message is recorded with the body `[]`, and relayed and replayed as a stream with no message
  and the real `grpc-status`; a failing status with no message is recorded without a body. A real server that sends
  several messages for a method whose type is `google.protobuf.Value` or `google.protobuf.ListValue` cannot keep the
  count in a JSON array, so the call is recorded as one message and the server logs a warning;
- the real server's trailing metadata (`x-cost`, a `-bin` key) reaches the client as trailers, and is recorded and
  replayed under `trailers` of the response, not as response headers; `grpc-status` and `grpc-message` stay with the
  response headers of a recording. `redactSecretsInLog` and `redactSecretsInRecordedExpectations` mask a sensitive
  trailer such as `x-api-key` as they mask a header;
- the `grpc-timeout` and `grpc-previous-rpc-attempts` request headers are not recorded, so a replayed call with another
  deadline or retry count still matches.

## Health checks

The server answers the gRPC health check, `grpc.health.v1.Health/Check`, by itself: it needs no descriptor and no
expectation, and cannot be turned off, so Kubernetes probes and client health checks work from the start.

The check with an empty service name is the server's overall status, `SERVING` unless you change it. A check for a
named service fails with `NOT_FOUND` until you register that service, so a misspelt name never looks healthy. Register
the inventory service, here as not serving, to test how the code under test reacts:

```bash
curl -s -X PUT http://localhost:1080/mockserver/grpc/health -d '{
  "service": "inventory.v1.InventoryService",
  "status": "NOT_SERVING"
}'
```

```text
{
  "status" : "registered",
  "service" : "inventory.v1.InventoryService",
  "servingStatus" : "NOT_SERVING"
}
```

`status` is one of `SERVING`, `NOT_SERVING`, `UNKNOWN` and `SERVICE_UNKNOWN`. The service `""` sets the overall
status, which applies to the empty name only; named services do not inherit it. `GET` lists what is set, the overall
status as `_default`:

```bash
curl -s http://localhost:1080/mockserver/grpc/health
```

```text
{
  "_default" : "SERVING",
  "inventory.v1.InventoryService" : "NOT_SERVING"
}
```

A reset clears every registration. Faults for a service, such as `UNAVAILABLE` for a share of its calls, latency or a
request quota, are a [chaos](chaos-testing.md) profile, set apart from the health status.

## Server reflection

The server answers the reflection protocol, `grpc.reflection.v1.ServerReflection` and `v1alpha`, from the loaded
descriptors, so `grpcurl`, `grpcui` and IDE plugins discover the services without a proto file:

```sh nocheck
grpcurl -plaintext localhost:1080 list
grpcurl -plaintext localhost:1080 describe inventory.v1.InventoryService
grpcurl -plaintext localhost:1080 describe inventory.v1.StockLevel
```

Reflection shows the loaded services to anyone who can call it. With `dataPlaneAuthenticationRequired` on
([Control plane authentication](control-plane-auth.md)), it needs the same credentials as the mocked methods
(`grpcurl -H 'authorization: Bearer <token>'`) and answers `UNAUTHENTICATED` without them; the health check stays open.

## gRPC over HTTP/3

With the [HTTP/3](http3.md) listener on, unary, server-streaming and bidirectional-streaming calls work over QUIC as
well, with the status in the trailing headers, and match the same expectations. Bidirectional streaming needs
`grpcBidiStreamingEnabled` there too.

## Reference

| Property | Default | What it sets |
| --- | --- | --- |
| `grpcEnabled` | `true` | whether gRPC calls are decoded and matched; they are only once a descriptor is loaded. The health check answers either way |
| `grpcDescriptorDirectory` | none | a directory of descriptor sets (`.dsc`, `.desc`) read at start-up |
| `grpcProtoDirectory` | none | a directory of `.proto` files compiled at start-up |
| `grpcProtocPath` | `protoc` | the compiler `grpcProtoDirectory` uses; set at start-up only, `PUT /mockserver/configuration` ignores it with a warning |
| `grpcBidiStreamingEnabled` | `false` | bidirectional streaming |
| `maxGrpcMessageSize` | `4194304` | the largest request message, in bytes |

Each is also an environment variable (`MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` and so on), a system property and a line
of the properties file ([Configuration](configuration.md)).

| Endpoint | Does |
| --- | --- |
| `PUT /mockserver/grpc/descriptors` | loads the descriptor set in the body; `201` |
| `PUT /mockserver/grpc/services` | lists the loaded services and their methods |
| `PUT /mockserver/grpc/clear` | removes every loaded descriptor; `200` |
| `PUT /mockserver/grpc/health` | sets a service's health status |
| `GET /mockserver/grpc/health` | lists the health statuses set |

These are control-plane endpoints, so [control plane authentication](control-plane-auth.md) applies to them.

| Action | For | Fields |
| --- | --- | --- |
| `httpResponse` | unary and client-streaming methods | `body` (the message as JSON), `headers` (`grpc-status`, `grpc-status-name`, `grpc-message`, metadata), `delay` |
| `grpcStreamResponse` | server-streaming methods | `messages` (`json`, `delay`, `templateType`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
| `grpcBidiResponse` | bidirectional methods | `messages`, `rules` (`matchJson`, `responses`), `statusName`, `statusMessage`, `headers`, `delay`, `closeConnection` |
