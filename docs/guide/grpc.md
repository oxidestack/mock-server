# Mocking gRPC services

How to mock gRPC services (unary, server-streaming, client-streaming and bidirectional calls) from proto descriptors,
with the same JSON expectations as REST.

![gRPC mocking](../../site/src/assets/upstream/MockServerGRPC.png)

## See it in action

The server converts gRPC (protobuf over HTTP/2) to JSON internally, so you mock gRPC services with the same
expectation format as REST. It also handles the rest of a real gRPC stack: [server reflection](#server-reflection)
(so `grpcurl` and `grpcui` can discover your services), [gRPC-Web](#grpc-web-support) for browser clients, and the
built-in [gRPC Health Checking Protocol](#grpc-health-checking-protocol) (which works even before any descriptor is
loaded). The minimal end-to-end flow:

<!-- example-setup
printf '%s' 'CvgDCg5ncmVldGluZy5wcm90bxIQY29tLmV4YW1wbGUuZ3JwYyIiCgxIZWxsb1JlcXVlc3QSEgoEbmFtZRgBIAEoCVIEbmFtZSIrCg1IZWxsb1Jlc3BvbnNlEhoKCGdyZWV0aW5nGAEgASgJUghncmVldGluZzLWAgoPR3JlZXRpbmdTZXJ2aWNlEksKCEdyZWV0aW5nEh4uY29tLmV4YW1wbGUuZ3JwYy5IZWxsb1JlcXVlc3QaHy5jb20uZXhhbXBsZS5ncnBjLkhlbGxvUmVzcG9uc2USUgoNTGlzdEdyZWV0aW5ncxIeLmNvbS5leGFtcGxlLmdycGMuSGVsbG9SZXF1ZXN0Gh8uY29tLmV4YW1wbGUuZ3JwYy5IZWxsb1Jlc3BvbnNlMAESVQoQQ29sbGVjdEdyZWV0aW5ncxIeLmNvbS5leGFtcGxlLmdycGMuSGVsbG9SZXF1ZXN0Gh8uY29tLmV4YW1wbGUuZ3JwYy5IZWxsb1Jlc3BvbnNlKAESSwoEQ2hhdBIeLmNvbS5leGFtcGxlLmdycGMuSGVsbG9SZXF1ZXN0Gh8uY29tLmV4YW1wbGUuZ3JwYy5IZWxsb1Jlc3BvbnNlKAEwAUIiChBjb20uZXhhbXBsZS5ncnBjQg5HcmVldGluZ1Byb3Rvc2IGcHJvdG8z' | base64 -d > greeting.dsc
curl -s -X PUT "http://localhost:1080/mockserver/grpc/descriptors" --data-binary @greeting.dsc
-->

1. **Compile your `.proto` to a descriptor set** and mount it into the container (or point
   `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` at the directory):

   ```sh
   mkdir -p descriptors
   protoc --descriptor_set_out=descriptors/service.dsc --include_imports service.proto

   # mount the whole descriptors directory and point the server at it
   docker run -d --rm \
     -p 1080:1080 \
     -v $(pwd)/descriptors:/descriptors \
     -e MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/descriptors \
     quay.io/oxidestack/mock-server:9.2.0-rc.1
   ```

   `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY` loads compiled `.dsc` descriptor sets (as above). To have the server compile
   raw `.proto` files at startup instead, use `MOCKSERVER_GRPC_PROTO_DIRECTORY`. See
   [Loading proto descriptors](#loading-proto-descriptors) for all three ways.

2. **Create a gRPC expectation.** The server adds `x-grpc-service` and `x-grpc-method` headers to the converted
   request; match on them to target a specific RPC:

   ```bash
   curl -s -X PUT http://localhost:1080/mockserver/expectation \
     -H "Content-Type: application/json" \
     -d '{
       "httpRequest": {
         "method": "POST",
         "path": "/com.example.grpc.GreetingService/Greeting",
         "headers": {
           "x-grpc-service": ["com.example.grpc.GreetingService"],
           "x-grpc-method": ["Greeting"]
         },
         "body": { "type": "JSON", "json": "{\"name\": \"World\"}" }
       },
       "httpResponse": {
         "statusCode": 200,
         "headers": { "grpc-status": ["0"] },
         "body": "{\"greeting\": \"Hello World\"}"
       }
     }'
   ```

3. **Call the gRPC endpoint** from your application or a gRPC client. The server encodes the JSON response back to
   protobuf and returns it as a valid gRPC response.

**You only need the gRPC headers on the request matcher.** The server remembers which service and method the call was
for, so the response above needs no `x-grpc-service` or `x-grpc-method`, only the JSON body. Setting them on the
response still works and takes precedence, which is useful when one expectation serves calls to more than one RPC.

**Where `grpc-status` ends up.** gRPC clients need the final status in a *trailer* (a terminal trailing HEADERS frame),
not a normal response header. You still write it as a header on the expectation, as above, and the server moves it to
the trailer, with `grpc-message` when set. The only real header on the response is `content-type: application/grpc`.
To return an error status, give `grpc-status` its numeric code (for example `"5"`) or use `grpc-status-name` with the
name (for example `"NOT_FOUND"`), optionally with a `grpc-message` description. gRPC-Web is the exception: browsers
cannot read HTTP/2 trailers, so for gRPC-Web requests the server puts the status in a trailer frame at the end of the
response body instead, with no change to how you write the expectation.

**Skip the response body and let the server make one.** If a matched gRPC expectation has a successful
(`grpc-status: 0`) response with *no* body, the server builds a schema-valid example message from the loaded
descriptor's response type and returns that, so the client receives a well-formed, type-correct protobuf message
instead of an empty frame. Every field gets a deterministic placeholder (strings `"string"`, numbers `0`, booleans
`true`, enums their first declared value, repeated fields one element, nested messages recursively, and well-known
types such as `google.protobuf.Timestamp` canonical values). This is handy for stubbing an endpoint when you only care
that a valid response comes back. Give an explicit body whenever you need specific values: an explicit body is always
used as it is.

**When no expectation matches.** That example message is made only for a *matched* expectation. A gRPC call that
matches nothing comes back as `grpc-status: 12` (`UNIMPLEMENTED`), the status a real gRPC server returns for a method
it does not implement, with a `grpc-message` naming the underlying HTTP 404 (`MockServer returned HTTP 404 Not
Found`). The server never invents a successful response for a call it has no expectation for, so a typo in the
service or method name, or a descriptor that does not match your expectations, shows up as a clear client-side error.
This applies over HTTP/1.1, HTTP/2 and HTTP/3.

That is one case of a general rule: **on a gRPC path, any response with a non-2xx HTTP status and no `grpc-status` of
its own is returned as a gRPC error**, with the mapping of the gRPC specification: 404 to `UNIMPLEMENTED`, 401 to
`UNAUTHENTICATED`, 403 to `PERMISSION_DENIED`, 400 to `INTERNAL`, 429, 502, 503 and 504 to `UNAVAILABLE`, anything
else to `UNKNOWN`. The response body is dropped, since it is not a protobuf message of the method's response type. This
covers an expectation you deliberately give a non-2xx status, and a non-2xx response from the real server when you use
the server as a gRPC forward proxy. If you want an error status *and* a body, or want to choose the code yourself, set
`grpc-status` or `grpc-status-name`: an explicit gRPC status always wins over the HTTP status.

**Client deadlines are honoured.** If your client sets a deadline (for example gRPC-Java's `withDeadlineAfter`, which
sends a `grpc-timeout` header) and it passes before the server has written the response, the call comes back as
`grpc-status: 4` (`DEADLINE_EXCEEDED`) and the late response is discarded. This matters when you combine a deadline
with a delay: an expectation that delays longer than the client's deadline returns `DEADLINE_EXCEEDED` *from the
server*, rather than the client giving up locally while the server carries on writing. The header is an ordinary
request header, so you can also match on it. This applies over HTTP/1.1, HTTP/2, HTTP/3 and gRPC-Web.

Deadlines apply to **streaming** calls too, and are enforced *mid-stream*: if the deadline passes part-way through a
server-streaming, client-streaming or bidirectional call, the server ends the stream there with `grpc-status: 4` and
sends no further messages, so a long stream of delayed messages is not written after your client has stopped
listening.

**Error messages can contain anything.** `grpc-message` is percent-encoded on the wire, as the gRPC specification
requires, so accented characters, other scripts, emoji, newlines and literal `%` signs survive the round trip: write
the plain text and the server handles the encoding. A conforming client decodes it back to exactly what you wrote.

**Message size limits.** A gRPC request message larger than `maxGrpcMessageSize` (default 4 MB, the default of
gRPC-Java and gRPC-Go) is rejected with `grpc-status: 8` (`RESOURCE_EXHAUSTED`). Raise the setting if you deliberately
mock large messages. If your client compresses with an algorithm the server cannot read, the call returns
`grpc-status: 12` (`UNIMPLEMENTED`) with a `grpc-accept-encoding: identity, gzip` header telling it what to use
instead.

MockServer's repository has gRPC examples in its
[examples/bruno/grpc](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno/grpc) and
[examples/curl/grpc_stream](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/grpc_stream)
folders. The detailed reference (streaming RPCs, descriptor upload, Docker) follows.

The server supports mocking gRPC services by transparently converting gRPC requests (protobuf over HTTP/2) into
JSON-over-HTTP requests internally. This allows the standard expectation matching engine to handle gRPC requests using
the same JSON format used for HTTP mocking.

## How gRPC mocking works

When the server receives a gRPC request:

1.  The protobuf binary body is decoded to JSON using the loaded proto descriptors
2.  The server adds metadata headers to the converted request:
    - `x-grpc-service` — the fully-qualified gRPC service name
    - `x-grpc-method` — the RPC method name
    - `x-grpc-original-content-type` — the original gRPC content type
3.  The converted JSON request is matched against active expectations
4.  The JSON response is encoded back to protobuf binary and returned as a gRPC response

This means you can set up gRPC expectations using the same JSON format and client APIs as HTTP mocking — no special gRPC
client tooling is needed.

## Loading proto descriptors

The server needs proto descriptors to convert between protobuf binary and JSON. There are three ways to load them:

### 1. Pre-compiled descriptor files

Compile your `.proto` files to descriptor sets and point the server at the directory:

```sh
protoc --descriptor_set_out=service.dsc --include_imports service.proto
```

Then configure the server:

```sh
-Dmockserver.grpcDescriptorDirectory="/path/to/descriptors"
```

Or via environment variable:

```sh
MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=/path/to/descriptors
```

### 2. Proto source files (auto-compiled)

Point the server at a directory of `.proto` source files and they will be compiled at startup using `protoc`:

```sh
-Dmockserver.grpcProtoDirectory="/path/to/protos"
```

This requires `protoc` to be available on the system PATH. If `protoc` is installed elsewhere, configure its path:

```sh
-Dmockserver.grpcProtocPath="/usr/local/bin/protoc"
```

### 3. REST API upload

Upload compiled descriptors at runtime via the REST API:

<!-- example-setup
cat greeting.dsc > service.dsc
-->

```sh
curl -v -X PUT "http://localhost:1080/mockserver/grpc/descriptors" \
  --data-binary @service.dsc
```

The Java client wraps this as `mockServerClient.uploadGrpcDescriptor(descriptorSetBytes)`, which sends the raw
descriptor set bytes as the request body and returns the client for chaining. A successful upload returns `201 Created`
with `{"status":"loaded"}`; an empty body returns `400 Bad Request`.

### Inspecting and clearing loaded descriptors

List every service (and its methods) currently loaded from any descriptor source, or clear them all, via the REST API:

```sh
curl -v -X PUT "http://localhost:1080/mockserver/grpc/services"

curl -v -X PUT "http://localhost:1080/mockserver/grpc/clear"
```

`PUT /mockserver/grpc/services` returns `200 OK` with a pretty-printed JSON array, one entry per service, each listing
its methods' names, input/output message types, and whether they are client- or server-streaming:

```json
[
  {
    "name": "com.example.grpc.GreetingService",
    "methods": [
      {
        "name": "Greeting",
        "inputType": "com.example.grpc.HelloRequest",
        "outputType": "com.example.grpc.HelloResponse",
        "clientStreaming": false,
        "serverStreaming": false
      }
    ]
  }
]
```

`PUT /mockserver/grpc/clear` removes every loaded descriptor (from all three loading methods above) and returns `200 OK`
with no body. The Java client exposes these as `mockServerClient.retrieveGrpcServices()` (returns the JSON as a
`String`) and `mockServerClient.clearGrpcDescriptors()` (returns the client for chaining). Both endpoints, like the
upload endpoint, are control-plane operations and are subject to [control plane authentication](control-plane-auth.md)
when it is enabled.

### Docker

When running the server in Docker, mount your proto files or descriptors into the container:

```sh
docker run -d --rm \
  -p 1080:1080 \
  -v /local/path/to/protos:/protos \
  -e MOCKSERVER_GRPC_PROTO_DIRECTORY=/protos \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

Neither this image nor MockServer's contains `protoc`, so with the image either load compiled descriptor sets
(`MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY`) or mount a statically linked `protoc` into the container and name it with
`MOCKSERVER_GRPC_PROTOC_PATH`.

## Creating gRPC expectations

Given a proto file such as:

```proto
syntax = "proto3";
package com.example.grpc;

service GreetingService {
  rpc Greeting (HelloRequest) returns (HelloResponse);
  rpc ListGreetings (HelloRequest) returns (stream HelloResponse);
}

message HelloRequest {
  string name = 1;
}

message HelloResponse {
  string greeting = 1;
}
```

You can create expectations that match on the JSON-converted request body and the gRPC metadata headers:

### Unary RPC

#### Unary RPC code examples

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("POST")
            .withPath("/com.example.grpc.GreetingService/Greeting")
            .withHeader("x-grpc-service", "com.example.grpc.GreetingService")
            .withHeader("x-grpc-method", "Greeting")
            .withBody(json("{\"name\": \"World\"}"))
    )
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("grpc-status", "0")
            .withBody("{\"greeting\": \"Hello World\"}")
    );
```

The Java examples leave out their static imports; add these when you copy one:

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import static org.mockserver.model.GrpcStreamResponse.grpcStreamResponse;
import static org.mockserver.model.Delay.delay;
import static java.util.concurrent.TimeUnit.MILLISECONDS;
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/com.example.grpc.GreetingService/Greeting",
        "headers": {
            "x-grpc-service": ["com.example.grpc.GreetingService"],
            "x-grpc-method": ["Greeting"]
        },
        "body": {
            "type": "JSON",
            "json": "{\"name\": \"World\"}"
        }
    },
    "httpResponse": {
        "statusCode": 200,
        "headers": {
            "grpc-status": ["0"]
        },
        "body": "{\"greeting\": \"Hello World\"}"
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, KeyToMultiValue

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="POST",
        path="/com.example.grpc.GreetingService/Greeting",
        headers=[
            KeyToMultiValue(name="x-grpc-service", values=["com.example.grpc.GreetingService"]),
            KeyToMultiValue(name="x-grpc-method", values=["Greeting"])
        ],
        body={"type": "JSON", "json": '{"name": "World"}'}
    )
).respond(
    HttpResponse(
        status_code=200,
        headers=[KeyToMultiValue(name="grpc-status", values=["0"])],
        body='{"greeting": "Hello World"}'
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(
    method: 'POST',
    path: '/com.example.grpc.GreetingService/Greeting',
    headers: [
      { name: 'x-grpc-service', values: ['com.example.grpc.GreetingService'] },
      { name: 'x-grpc-method', values: ['Greeting'] }
    ],
    body: { type: 'JSON', json: '{"name": "World"}' }
  )
).respond(
  HttpResponse.new(
    status_code: 200,
    headers: [{ name: 'grpc-status', values: ['0'] }],
    body: '{"greeting": "Hello World"}'
  )
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().
        Method("POST").
        Path("/com.example.grpc.GreetingService/Greeting").
        Header("x-grpc-service", "com.example.grpc.GreetingService").
        Header("x-grpc-method", "Greeting").
        JSONBody(`{"name": "World"}`),
).Respond(
    mockserver.Response().
        StatusCode(200).
        Header("grpc-status", "0").
        Body(`{"greeting": "Hello World"}`),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request()
        .WithMethod("POST")
        .WithPath("/com.example.grpc.GreetingService/Greeting")
        .WithHeader("x-grpc-service", "com.example.grpc.GreetingService")
        .WithHeader("x-grpc-method", "Greeting")
        .WithJsonBody("{\"name\": \"World\"}")
).Respond(
    HttpResponse.Response()
        .WithStatusCode(200)
        .WithHeader("grpc-status", "0")
        .WithBody("{\"greeting\": \"Hello World\"}")
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse};
use serde_json::json;

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(
    HttpRequest::new()
        .method("POST")
        .path("/com.example.grpc.GreetingService/Greeting")
        .header("x-grpc-service", "com.example.grpc.GreetingService")
        .header("x-grpc-method", "Greeting")
        .json_body(json!({"name": "World"}))
).respond(
    HttpResponse::new()
        .status_code(200)
        .header("grpc-status", "0")
        .body(r#"{"greeting": "Hello World"}"#)
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpResponse;

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()
        ->method('POST')
        ->path('/com.example.grpc.GreetingService/Greeting')
        ->header('x-grpc-service', 'com.example.grpc.GreetingService')
        ->header('x-grpc-method', 'Greeting')
        ->jsonBody(['name' => 'World'])
)->respond(
    HttpResponse::response()
        ->statusCode(200)
        ->header('grpc-status', '0')
        ->body('{"greeting": "Hello World"}')
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.GreetingService/Greeting",
    "headers": {
      "x-grpc-service": ["com.example.grpc.GreetingService"],
      "x-grpc-method": ["Greeting"]
    },
    "body": {
      "type": "JSON",
      "json": "{\"name\": \"World\"}"
    }
  },
  "httpResponse": {
    "statusCode": 200,
    "headers": {
      "grpc-status": ["0"]
    },
    "body": "{\"greeting\": \"Hello World\"}"
  }
}'
```

<!-- /tabs -->

### Server streaming RPC

For server streaming RPCs, use a gRPC stream response to return multiple messages. Each message can have an optional
delay:

#### Server streaming RPC code examples

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("POST")
            .withPath("/com.example.grpc.GreetingService/ListGreetings")
            .withHeader("x-grpc-service", "com.example.grpc.GreetingService")
            .withHeader("x-grpc-method", "ListGreetings")
    )
    .respondWithGrpcStream(
        grpcStreamResponse()
            .withStatusName("OK")
            .withMessage("{\"greeting\": \"Hello Alice\"}")
            .withMessage("{\"greeting\": \"Hello Bob\"}", delay(MILLISECONDS, 100))
            .withMessage("{\"greeting\": \"Hello Charlie\"}", delay(MILLISECONDS, 200))
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/com.example.grpc.GreetingService/ListGreetings",
        "headers": {
            "x-grpc-service": ["com.example.grpc.GreetingService"],
            "x-grpc-method": ["ListGreetings"]
        }
    },
    "grpcStreamResponse": {
        "statusName": "OK",
        "messages": [
            {"json": "{\"greeting\": \"Hello Alice\"}"},
            {"json": "{\"greeting\": \"Hello Bob\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 100}},
            {"json": "{\"greeting\": \"Hello Charlie\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 200}}
        ]
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, KeyToMultiValue, GrpcStreamResponse, GrpcStreamMessage, Delay

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="POST",
        path="/com.example.grpc.GreetingService/ListGreetings",
        headers=[
            KeyToMultiValue(name="x-grpc-service", values=["com.example.grpc.GreetingService"]),
            KeyToMultiValue(name="x-grpc-method", values=["ListGreetings"])
        ]
    )
).respond_with_grpc_stream(
    GrpcStreamResponse(
        status_name="OK",
        messages=[
            GrpcStreamMessage(json='{"greeting": "Hello Alice"}'),
            GrpcStreamMessage(json='{"greeting": "Hello Bob"}', delay=Delay(time_unit="MILLISECONDS", value=100)),
            GrpcStreamMessage(json='{"greeting": "Hello Charlie"}', delay=Delay(time_unit="MILLISECONDS", value=200))
        ]
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(
    method: 'POST',
    path: '/com.example.grpc.GreetingService/ListGreetings',
    headers: [
      KeyToMultiValue.new(name: 'x-grpc-service', values: ['com.example.grpc.GreetingService']),
      KeyToMultiValue.new(name: 'x-grpc-method', values: ['ListGreetings'])
    ]
  )
).respond_with_grpc_stream(
  GrpcStreamResponse.new(
    status_name: 'OK',
    messages: [
      GrpcStreamMessage.new(json: '{"greeting": "Hello Alice"}'),
      GrpcStreamMessage.new(json: '{"greeting": "Hello Bob"}', delay: Delay.new(time_unit: 'MILLISECONDS', value: 100)),
      GrpcStreamMessage.new(json: '{"greeting": "Hello Charlie"}', delay: Delay.new(time_unit: 'MILLISECONDS', value: 200))
    ]
  )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.GreetingService/ListGreetings",
    "headers": {
      "x-grpc-service": ["com.example.grpc.GreetingService"],
      "x-grpc-method": ["ListGreetings"]
    }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"greeting\": \"Hello Alice\"}"},
      {"json": "{\"greeting\": \"Hello Bob\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 100}},
      {"json": "{\"greeting\": \"Hello Charlie\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 200}}
    ]
  }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
  ""httpRequest"": {
    ""method"": ""POST"",
    ""path"": ""/com.example.grpc.GreetingService/ListGreetings"",
    ""headers"": {
      ""x-grpc-service"": [""com.example.grpc.GreetingService""],
      ""x-grpc-method"": [""ListGreetings""]
    }
  },
  ""grpcStreamResponse"": {
    ""statusName"": ""OK"",
    ""messages"": [
      {""json"": ""{\""greeting\"": \""Hello Alice\""}""},
      {""json"": ""{\""greeting\"": \""Hello Bob\""}"", ""delay"": {""timeUnit"": ""MILLISECONDS"", ""value"": 100}},
      {""json"": ""{\""greeting\"": \""Hello Charlie\""}"", ""delay"": {""timeUnit"": ""MILLISECONDS"", ""value"": 200}}
    ]
  }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.GreetingService/ListGreetings",
    "headers": {
      "x-grpc-service": ["com.example.grpc.GreetingService"],
      "x-grpc-method": ["ListGreetings"]
    }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"greeting\": \"Hello Alice\"}"},
      {"json": "{\"greeting\": \"Hello Bob\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 100}},
      {"json": "{\"greeting\": \"Hello Charlie\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 200}}
    ]
  }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// gRPC stream responses are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => [
            'method' => 'POST',
            'path' => '/com.example.grpc.GreetingService/ListGreetings',
            'headers' => [
                'x-grpc-service' => ['com.example.grpc.GreetingService'],
                'x-grpc-method' => ['ListGreetings'],
            ],
        ],
        'grpcStreamResponse' => [
            'statusName' => 'OK',
            'messages' => [
                ['json' => '{"greeting": "Hello Alice"}'],
                ['json' => '{"greeting": "Hello Bob"}', 'delay' => ['timeUnit' => 'MILLISECONDS', 'value' => 100]],
                ['json' => '{"greeting": "Hello Charlie"}', 'delay' => ['timeUnit' => 'MILLISECONDS', 'value' => 200]],
            ],
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.GreetingService/ListGreetings",
    "headers": {
      "x-grpc-service": ["com.example.grpc.GreetingService"],
      "x-grpc-method": ["ListGreetings"]
    }
  },
  "grpcStreamResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"greeting\": \"Hello Alice\"}"},
      {"json": "{\"greeting\": \"Hello Bob\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 100}},
      {"json": "{\"greeting\": \"Hello Charlie\"}", "delay": {"timeUnit": "MILLISECONDS", "value": 200}}
    ]
  }
}'
```

<!-- /tabs -->

### Client streaming RPC

Client streaming requests are converted with the combined stream messages in the request body. The server adds an
`x-grpc-client-streaming` header to indicate this is a client streaming request. Client streaming support is limited —
see [Limitations](#limitations) below.

### Bidirectional streaming RPC (experimental)

The server supports true bidirectional (bidi) gRPC streaming, where both the client and server can send messages
independently and interleaved on a single stream. This requires the `grpcBidiStreamingEnabled` configuration flag to be
set to `true` (default is `false`). See [gRPC configuration](#grpc-configuration).

A `grpcBidiResponse` action supports two response mechanisms:

- **Eager messages** — messages sent immediately when the stream is established (before any client message is received)
- **Reactive rules** — each inbound client message is matched against rules in order; the first rule whose `matchJson`
  matches emits its responses. The `matchJson` field supports exact string match and a regular expression that must
  match the whole message

Each reactive-rule response message can optionally be a **response template** by setting its `templateType` to
`VELOCITY` or `MUSTACHE`. A templated response is rendered against the matched inbound message (exposed as the request
body), so the reply can echo or derive fields from the request — for example `{"greeting": "Hi
\$jsonPath.find(\\"\$.name\\")"}` — and can transition scenario state ([Stateful scenarios](stateful-scenarios.md)) via
`\$scenario.set('name','state')` on an inbound match. Templating is opt-in: response messages with no `templateType` are
sent exactly as written. `JAVASCRIPT` is not supported for bidi stream responses.

#### Bidirectional streaming RPC code examples

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withMethod("POST")
            .withPath("/com.example.grpc.ChatService/BidiChat")
            .withHeader("x-grpc-service", "com.example.grpc.ChatService")
            .withHeader("x-grpc-method", "BidiChat")
    )
    .respondWithGrpcBidi(
        grpcBidiResponse()
            .withStatusName("OK")
            .withMessage("{\"message\": \"Welcome to the chat!\"}")
            .withRule(grpcBidiRule("{\"message\": \"hello\"}")
                .withResponse("{\"message\": \"Hello! How can I help?\"}"))
            .withRule(grpcBidiRule(".*goodbye.*")
                .withResponse("{\"message\": \"Goodbye! Have a nice day.\"}"))
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "method": "POST",
        "path": "/com.example.grpc.ChatService/BidiChat",
        "headers": {
            "x-grpc-service": ["com.example.grpc.ChatService"],
            "x-grpc-method": ["BidiChat"]
        }
    },
    "grpcBidiResponse": {
        "statusName": "OK",
        "messages": [
            {"json": "{\"message\": \"Welcome to the chat!\"}"}
        ],
        "rules": [
            {
                "matchJson": "{\"message\": \"hello\"}",
                "responses": [
                    {"json": "{\"message\": \"Hello! How can I help?\"}"}
                ]
            },
            {
                "matchJson": ".*goodbye.*",
                "responses": [
                    {"json": "{\"message\": \"Goodbye! Have a nice day.\"}"}
                ]
            }
        ]
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import (
    MockServerClient, HttpRequest, KeyToMultiValue,
    GrpcBidiResponse, GrpcBidiRule, GrpcStreamMessage,
)

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(
        method="POST",
        path="/com.example.grpc.ChatService/BidiChat",
        headers=[
            KeyToMultiValue(name="x-grpc-service", values=["com.example.grpc.ChatService"]),
            KeyToMultiValue(name="x-grpc-method", values=["BidiChat"])
        ]
    )
).respond_with_grpc_bidi(
    GrpcBidiResponse(
        status_name="OK",
        messages=[GrpcStreamMessage(json='{"message": "Welcome to the chat!"}')],
        rules=[
            GrpcBidiRule(
                match_json='{"message": "hello"}',
                responses=[GrpcStreamMessage(json='{"message": "Hello! How can I help?"}')]
            ),
            GrpcBidiRule(
                match_json='.*goodbye.*',
                responses=[GrpcStreamMessage(json='{"message": "Goodbye! Have a nice day."}')]
            ),
        ]
    )
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(
    method: 'POST',
    path: '/com.example.grpc.ChatService/BidiChat',
    headers: [
      KeyToMultiValue.new(name: 'x-grpc-service', values: ['com.example.grpc.ChatService']),
      KeyToMultiValue.new(name: 'x-grpc-method', values: ['BidiChat'])
    ]
  )
).respond_with_grpc_bidi(
  GrpcBidiResponse.new(
    status_name: 'OK',
    messages: [GrpcStreamMessage.new(json: '{"message": "Welcome to the chat!"}')],
    rules: [
      GrpcBidiRule.new(
        match_json: '{"message": "hello"}',
        responses: [GrpcStreamMessage.new(json: '{"message": "Hello! How can I help?"}')]
      ),
      GrpcBidiRule.new(
        match_json: '.*goodbye.*',
        responses: [GrpcStreamMessage.new(json: '{"message": "Goodbye! Have a nice day."}')]
      )
    ]
  )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.ChatService/BidiChat",
    "headers": {
      "x-grpc-service": ["com.example.grpc.ChatService"],
      "x-grpc-method": ["BidiChat"]
    }
  },
  "grpcBidiResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"message\": \"Welcome to the chat!\"}"}
    ],
    "rules": [
      {
        "matchJson": "{\"message\": \"hello\"}",
        "responses": [
          {"json": "{\"message\": \"Hello! How can I help?\"}"}
        ]
      },
      {
        "matchJson": ".*goodbye.*",
        "responses": [
          {"json": "{\"message\": \"Goodbye! Have a nice day.\"}"}
        ]
      }
    ]
  }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
  ""httpRequest"": {
    ""method"": ""POST"",
    ""path"": ""/com.example.grpc.ChatService/BidiChat"",
    ""headers"": {
      ""x-grpc-service"": [""com.example.grpc.ChatService""],
      ""x-grpc-method"": [""BidiChat""]
    }
  },
  ""grpcBidiResponse"": {
    ""statusName"": ""OK"",
    ""messages"": [
      {""json"": ""{\""message\"": \""Welcome to the chat!\""}""}
    ],
    ""rules"": [
      {
        ""matchJson"": ""{\""message\"": \""hello\""}"",
        ""responses"": [
          {""json"": ""{\""message\"": \""Hello! How can I help?\""}""}
        ]
      },
      {
        ""matchJson"": "".*goodbye.*"",
        ""responses"": [
          {""json"": ""{\""message\"": \""Goodbye! Have a nice day.\""}""}
        ]
      }
    ]
  }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.ChatService/BidiChat",
    "headers": {
      "x-grpc-service": ["com.example.grpc.ChatService"],
      "x-grpc-method": ["BidiChat"]
    }
  },
  "grpcBidiResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"message\": \"Welcome to the chat!\"}"}
    ],
    "rules": [
      {
        "matchJson": "{\"message\": \"hello\"}",
        "responses": [
          {"json": "{\"message\": \"Hello! How can I help?\"}"}
        ]
      },
      {
        "matchJson": ".*goodbye.*",
        "responses": [
          {"json": "{\"message\": \"Goodbye! Have a nice day.\"}"}
        ]
      }
    ]
  }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

{% raw %}

```php
// gRPC bidi responses are not supported in the PHP client;
// use the REST API directly
$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => 'PUT',
    CURLOPT_POSTFIELDS => json_encode([[
        'httpRequest' => [
            'method' => 'POST',
            'path' => '/com.example.grpc.ChatService/BidiChat',
            'headers' => [
                'x-grpc-service' => ['com.example.grpc.ChatService'],
                'x-grpc-method' => ['BidiChat'],
            ],
        ],
        'grpcBidiResponse' => [
            'statusName' => 'OK',
            'messages' => [
                ['json' => '{"message": "Welcome to the chat!"}'],
            ],
            'rules' => [
                [
                    'matchJson' => '{"message": "hello"}',
                    'responses' => [['json' => '{"message": "Hello! How can I help?"}']],
                ],
                [
                    'matchJson' => '.*goodbye.*',
                    'responses' => [['json' => '{"message": "Goodbye! Have a nice day."}']],
                ],
            ],
        ],
    ]]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json; charset=utf-8'],
]);
curl_exec($ch);
curl_close($ch);
```

{% endraw %}

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/com.example.grpc.ChatService/BidiChat",
    "headers": {
      "x-grpc-service": ["com.example.grpc.ChatService"],
      "x-grpc-method": ["BidiChat"]
    }
  },
  "grpcBidiResponse": {
    "statusName": "OK",
    "messages": [
      {"json": "{\"message\": \"Welcome to the chat!\"}"}
    ],
    "rules": [
      {
        "matchJson": "{\"message\": \"hello\"}",
        "responses": [
          {"json": "{\"message\": \"Hello! How can I help?\"}"}
        ]
      },
      {
        "matchJson": ".*goodbye.*",
        "responses": [
          {"json": "{\"message\": \"Goodbye! Have a nice day.\"}"}
        ]
      }
    ]
  }
}'
```

<!-- /tabs -->

#### Supported features (bidi streaming)

- **Times-limiting** — `grpcBidiResponse` expectations support `times(n)`; a `times(1)` bidi expectation will match once
  and then be exhausted, just like other expectation types.
- **Request logging and verification** — bidi requests are recorded in the request log and are verifiable via the
  verification API.
- **Per-message delay** — each eager message and rule response can have a per-message `delay`; messages are written
  after the configured delay elapses, chained sequentially so ordering is preserved. The top-level action `delay` is
  applied before the initial response HEADERS frame.
- **Abandoned stream cleanup** — if a client disconnects or abandons a bidi stream without sending END_STREAM, the
  expectation is cleaned up automatically (responseInProgress is cleared so the expectation can be removed when
  exhausted).

#### Requirements (bidi streaming)

- Bidi streaming requires the `grpcBidiStreamingEnabled=true` flag. Without it, a `grpcBidiResponse` expectation will
  return HTTP 501.

## Matching gRPC requests

Since gRPC requests are converted to JSON, all standard the server matchers work:

- **Path matching** — match on `/package.ServiceName/MethodName`
- **Header matching** — match on `x-grpc-service` and `x-grpc-method` headers
- **JSON body matching** — match on the JSON-converted protobuf body using exact match, JSON Schema, JsonPath, etc.
- **Regex** — use regex matchers on any field
- **Custom metadata** — any metadata your client sends (for example `x-tenant-id`) is an ordinary header on the
  converted request, so match on it the same way

## Binary metadata (`-bin` keys)

gRPC treats any metadata key whose name ends in `-bin` as binary: the value travels over the wire base64-encoded. The
server never encodes or decodes these values — it passes them through exactly as written. **So write the value already
base64-encoded**, both when matching a request and when setting a response header.

For example, to match metadata that your client sets as the four raw bytes `0x01 0x02 0x03 0x04`, base64-encode them
first and match on the result:

```text
metadata key:    x-trace-bin
raw bytes:       0x01 0x02 0x03 0x04
value to use:    AQIDBA==   (or AQIDBA — see below)
```

**Padding does not matter.** Most base64 encoders (including Java's `Base64.getEncoder()`) add `=` padding, producing
`AQIDBA==`. The gRPC wire format omits that padding, so what actually arrives from a real gRPC client is `AQIDBA`. The
server compares `-bin` values with the padding ignored, so both spellings match the same request and you do not have to
know which one your client library produces.

This padding-insensitive comparison applies *only* to header names ending in `-bin` — the padding of any other header
value is significant, as before.

Apart from the padding, a `-bin` value is compared exactly like any other header value. In particular header matching is
case-insensitive, so two base64 values differing only in letter case are treated as equal even though they decode to
different bytes. This is long-standing behaviour for every header, not something specific to `-bin`, but it is worth
knowing when your metadata is binary.

## gRPC status codes

For unary RPCs, set the gRPC status via the `grpc-status` response header (as shown in the unary example above). For
server streaming RPCs, use the `statusName` field in the `grpcStreamResponse` action instead. You can also set a
`grpc-message` header (unary) or `statusMessage` field (streaming) to provide error details. Standard gRPC status codes
are supported:

| Code | Name                |
|------|---------------------|
| 0    | OK                  |
| 1    | CANCELLED           |
| 2    | UNKNOWN             |
| 3    | INVALID_ARGUMENT    |
| 4    | DEADLINE_EXCEEDED   |
| 5    | NOT_FOUND           |
| 6    | ALREADY_EXISTS      |
| 7    | PERMISSION_DENIED   |
| 8    | RESOURCE_EXHAUSTED  |
| 9    | FAILED_PRECONDITION |
| 10   | ABORTED             |
| 11   | OUT_OF_RANGE        |
| 12   | UNIMPLEMENTED       |
| 13   | INTERNAL            |
| 14   | UNAVAILABLE         |
| 15   | DATA_LOSS           |
| 16   | UNAUTHENTICATED     |

## Forwarding & recording gRPC calls

As well as returning mocked responses, the server can **forward a gRPC call to a real upstream gRPC server** and
**record the exchange** so it can later be replayed as a mock — the same record-then-mock workflow available for HTTP.
This is useful for capturing real service behaviour once and then testing offline against the recording.

Forwarding happens when a gRPC request either matches a `forward` expectation, or (in proxy mode) matches no expectation
at all. The server re-encodes the request back into gRPC protobuf framing, relays it upstream over HTTP/2, then decodes
the framed response and returns it to your client — all transparently, so your gRPC client is unaware a proxy is in the
path.

Forward a specific method to an upstream gRPC server:

#### Forward gRPC call code examples

<!-- tabs -->

**Java**

```java
new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/com.example.grpc.GreetingService/Greeting")
    )
    .forward(
        forward()
            .withHost("upstream-grpc.example.com")
            .withPort(50051)
    );
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/com.example.grpc.GreetingService/Greeting"
    },
    "httpForward": {
        "host": "upstream-grpc.example.com",
        "port": 50051
    }
}).then(
    function () { console.log("expectation created"); },
    function (error) { console.log(error); }
);
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward

client = MockServerClient("localhost", 1080)
client.when(
    HttpRequest(path="/com.example.grpc.GreetingService/Greeting")
).forward(
    HttpForward(host="upstream-grpc.example.com", port=50051)
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)
client.when(
  HttpRequest.new(path: '/com.example.grpc.GreetingService/Greeting')
).forward(
  HttpForward.new(host: 'upstream-grpc.example.com', port: 50051)
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)
client.When(
    mockserver.Request().Path("/com.example.grpc.GreetingService/Greeting"),
).Forward(
    mockserver.Forward().
        Host("upstream-grpc.example.com").
        Port(50051),
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);
client.When(
    HttpRequest.Request().WithPath("/com.example.grpc.GreetingService/Greeting")
).Forward(
    HttpForward.Forward()
        .WithHost("upstream-grpc.example.com")
        .WithPort(50051)
);
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest, HttpForward};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();
client.when(
    HttpRequest::new().path("/com.example.grpc.GreetingService/Greeting")
).forward(
    HttpForward::new("upstream-grpc.example.com", 50051)
).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\HttpForward;

$client = new MockServerClient('localhost', 1080);
$client->when(
    HttpRequest::request()
        ->path('/com.example.grpc.GreetingService/Greeting')
)->forward(
    HttpForward::forward()
        ->host('upstream-grpc.example.com')
        ->port(50051)
);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": {
    "path": "/com.example.grpc.GreetingService/Greeting"
  },
  "httpForward": {
    "host": "upstream-grpc.example.com",
    "port": 50051
  }
}'
```

Provided a [proto descriptor](#loading-proto-descriptors) is loaded, the forwarded exchange is recorded with the decoded
gRPC method path, status, and message JSON. Retrieve the recording as replayable expectations and re-apply it later to
serve the same responses without the upstream:

<!-- /tabs -->

#### Record & replay gRPC calls code examples

<!-- tabs -->

**Java**

```java
// after driving traffic through the proxy, snapshot what was forwarded
Expectation[] recorded = new MockServerClient("localhost", 1080)
    .retrieveRecordedExpectations(
        request().withPath("/com.example.grpc.GreetingService/Greeting")
    );

// (later, offline) replay the captured responses as mocks
new MockServerClient("localhost", 1080).upsert(recorded);
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var client = mockServerClient("localhost", 1080);

// after driving traffic through the proxy, snapshot what was forwarded
client.retrieveRecordedExpectations({
    "path": "/com.example.grpc.GreetingService/Greeting"
}).then(function (recorded) {
    // (later, offline) replay the captured responses as mocks
    recorded.forEach(function (expectation) {
        client.mockAnyResponse(expectation);
    });
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest

client = MockServerClient("localhost", 1080)

# after driving traffic through the proxy, snapshot what was forwarded
recorded = client.retrieve_recorded_expectations(
    HttpRequest(path="/com.example.grpc.GreetingService/Greeting")
)

# (later, offline) replay the captured responses as mocks
client.upsert(*recorded)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = MockServer::Client.new('localhost', 1080)

# after driving traffic through the proxy, snapshot what was forwarded
recorded = client.retrieve_recorded_expectations(
  request: HttpRequest.new(path: '/com.example.grpc.GreetingService/Greeting')
)

# (later, offline) replay the captured responses as mocks
client.upsert(*recorded)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)

// after driving traffic through the proxy, snapshot what was forwarded
recorded, _ := client.RetrieveRecordedExpectations(
    mockserver.Request().Path("/com.example.grpc.GreetingService/Greeting"),
)

// (later, offline) replay the captured responses as mocks
client.Upsert(recorded...)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

using var client = new MockServerClient("localhost", 1080);

// after driving traffic through the proxy, snapshot what was forwarded
var recorded = client.RetrieveRecordedExpectations(
    HttpRequest.Request().WithPath("/com.example.grpc.GreetingService/Greeting")
);

// (later, offline) replay the captured responses as mocks
client.Upsert(recorded.ToArray());
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, HttpRequest};

let client = ClientBuilder::new("localhost", 1080).build().unwrap();

// after driving traffic through the proxy, snapshot what was forwarded
let recorded = client.retrieve_recorded_expectations(
    Some(&HttpRequest::new().path("/com.example.grpc.GreetingService/Greeting"))
).unwrap();

// (later, offline) replay the captured responses as mocks
client.upsert(&recorded).unwrap();
```

**PHP**

```php
use MockServer\MockServerClient;
use MockServer\HttpRequest;
use MockServer\Expectation;

$client = new MockServerClient('localhost', 1080);

// after driving traffic through the proxy, snapshot what was forwarded
$recorded = $client->retrieveRecordedExpectations(
    HttpRequest::request()
        ->path('/com.example.grpc.GreetingService/Greeting')
);

// (later, offline) replay the captured responses as mocks
foreach ($recorded as $expectation) {
    $client->upsertExpectation(Expectation::fromArray($expectation));
}
```

**REST API**

```bash status=200,400
# after driving traffic through the proxy, snapshot what was forwarded
curl -v -X PUT "http://localhost:1080/mockserver/retrieve?type=RECORDED_EXPECTATIONS&format=JSON" -d '{
  "path": "/com.example.grpc.GreetingService/Greeting"
}' > recorded-expectations.json

# (later, offline) replay the captured responses as mocks
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d @recorded-expectations.json
```

<!-- /tabs -->

**What is supported:**

- **Unary and client-streaming** requests, and **unary and server-streaming** responses, are forwarded and recorded.
- **Decoding requires a proto descriptor on the proxy.** Load one via `grpcDescriptorDirectory`, `grpcProtoDirectory`,
  or the `PUT /mockserver/grpc/descriptors` REST API before forwarding. Without a descriptor the gRPC bytes are still
  forwarded, but the recording is undecoded (binary body only).
- **Fully bidirectional streaming** forward is not yet supported.
- **Reach HTTPS/HTTP-2 gRPC servers over TLS.** A plaintext (h2c) upstream may receive the forwarded call over HTTP/1.1;
  most real gRPC servers require HTTP/2 over TLS, which is reached via ALPN.


## Limitations

- **Unary RPC** — fully supported
- **Server streaming RPC** — fully supported via `grpcStreamResponse`
- **Client streaming RPC** — limited support; stream messages are aggregated into a single request body
- **Bidirectional streaming RPC** — experimental support via `grpcBidiResponse` (requires
  `grpcBidiStreamingEnabled=true`); see [Bidirectional Streaming](#bidirectional-streaming-rpc-experimental) above for
  details and known limitations

## gRPC fault injection (chaos)

The server can inject gRPC-level faults — `UNAVAILABLE`, `DEADLINE_EXCEEDED`, `RESOURCE_EXHAUSTED`, and other status
codes — into matched RPC calls, with optional latency and request-quota controls. Faults are registered per gRPC service
name via a dedicated control-plane endpoint and apply before the request is converted.

This is separate from the health-check serving-status feature described below. [Chaos testing](chaos-testing.md) has the full profile
reference and REST API examples.

## gRPC health checking protocol

Kubernetes readiness and liveness probes commonly use the [gRPC Health Checking
Protocol](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) (`grpc.health.v1.Health/Check`) to verify
that a service is ready to receive traffic. The server auto-responds to this well-known method **without requiring a
proto descriptor** — the server encodes and decodes its messages itself, so health checks work out of the box even when
no descriptors have been loaded.

Health checking is always available — it is built in and cannot be disabled via a configuration property; the server
answers any gRPC request whose content-type is gRPC and whose path matches the well-known health-check method. You can
set the status for individual services, and for the overall server, via a REST endpoint.

A `Check` for a service that has never had a status registered **fails with gRPC status `NOT_FOUND`**, as the
health-checking protocol requires — it does not report `SERVING`. This means a mistyped service name surfaces as an
error rather than quietly looking healthy. Register each service whose health you want to check:

```sh
curl -v -X PUT "http://localhost:1080/mockserver/grpc/health" \
  -H "Content-Type: application/json" \
  -d '{"service": "my.payments.PaymentService", "status": "SERVING"}'
```

The overall-server health check — the one that uses the **empty service name** (`""`) — always answers and never returns
`NOT_FOUND`. Its status defaults to `SERVING` and can be overridden. Note that setting the overall status applies *only*
to that empty-name check; it is not a default inherited by named services.

**Behaviour change.** A `Check` for an unregistered service name previously returned the overall default status —
usually `SERVING` — so a mistyped service name reported healthy, and a test asserting that a dependency was unhealthy
passed without proving anything. If you relied on setting the overall status to cover every service, register each
service explicitly with the `PUT` above.

### ServingStatus values

| Value | Proto code | Meaning |
|----|----|----|
| `SERVING` | 1 | The service is healthy and ready to accept requests (default) |
| `NOT_SERVING` | 2 | The service is temporarily unavailable (probe will fail) |
| `UNKNOWN` | 0 | Status is unknown |
| `SERVICE_UNKNOWN` | 3 | The named service is not known to this server. Used by the streaming `Watch` method; a `Check` for an unknown service fails with gRPC status `NOT_FOUND` instead of returning this value |

### REST API

**Override the status for a named service:**

```sh
curl -v -X PUT "http://localhost:1080/mockserver/grpc/health" \
  -H "Content-Type: application/json" \
  -d '{"service": "my.payments.PaymentService", "status": "NOT_SERVING"}'
```

Set `service` to the fully-qualified gRPC service name. Registering a service is also what makes it checkable at all —
an unregistered name fails with `NOT_FOUND`. Use an empty string (`""`) to set the *overall* server status, which is the
status reported to a health check that uses the empty service name; it is not inherited by named services. The response
confirms the registration:

```json
{ "status": "registered", "service": "my.payments.PaymentService", "servingStatus": "NOT_SERVING" }
```

**Read all current status overrides:**

```sh
curl -v "http://localhost:1080/mockserver/grpc/health"
```

Returns a JSON object mapping service names to their current status. The empty string key (`"_default"`) shows the
global default:

```json
{
  "_default": "SERVING",
  "my.payments.PaymentService": "NOT_SERVING"
}
```

All status overrides are cleared on server reset. The `GET` endpoint returns only services that have had their status
explicitly set, plus the global default.

### How it works

When the server receives a request whose path is exactly `/grpc.health.v1.Health/Check`, the request is answered before
any descriptor lookup, so no proto descriptor for the health service is needed. The server decodes the 5-byte gRPC frame
header, parses the protobuf `HealthCheckRequest` (field 1, the service name) and looks the service up among the
registered statuses. A named service that has no registered status fails the RPC with gRPC status `NOT_FOUND` and no
message body; the empty service name always resolves, to the overall status. Otherwise the response is a gRPC-framed
`HealthCheckResponse` (field 1 = status enum varint). The whole path bypasses the expectation matching engine so health
checks always respond, even with no expectations registered.

## Server reflection

The server supports the **gRPC Server Reflection Protocol** out of the box. Tools such as `grpcurl` and `grpcui` can use
reflection to discover services and describe message types without needing a local `.proto` file.

Both the v1 and v1alpha reflection service paths are supported:

- `/grpc.reflection.v1.ServerReflection/ServerReflectionInfo`
- `/grpc.reflection.v1alpha.ServerReflection/ServerReflectionInfo`

The reflection service answers from the proto descriptors already loaded into the server (via `grpcDescriptorDirectory`,
`grpcProtoDirectory`, or the REST API upload). No additional configuration is required.

Reflection shows anyone who can call it the services and message types you have loaded. If you turn on data-plane
authentication (`dataPlaneAuthenticationRequired`, [API security](control-plane-auth.md)), reflection needs the same
credentials as your mocked methods (with `grpcurl`, pass them with `-H 'authorization: Bearer \<token\>'`); without them
it answers gRPC status `UNAUTHENTICATED`. The health check described above stays open, so liveness and readiness probes
keep working.

### Example: listing services with grpcurl

These need `grpcurl`, which the example check does not run.

```sh nocheck
# List all services known to the server
grpcurl -plaintext localhost:1080 list

# Describe a specific service
grpcurl -plaintext localhost:1080 describe com.example.grpc.GreetingService

# Describe a message type
grpcurl -plaintext localhost:1080 describe com.example.grpc.HelloRequest
```

### Limitation

The server's gRPC path is buffered-unary: each HTTP/2 request carries exactly one gRPC message. The reflection handler
therefore processes a single `ServerReflectionRequest` per call. This is sufficient for `grpcurl list`, single symbol
lookups, and single file lookups. Fully interactive bidirectional-streaming reflection (a long-lived stream with
multiple back-and-forth messages) is not supported by the current pipeline.

## gRPC-Web support

The server supports [gRPC-Web](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-WEB.md), the variant of gRPC
designed for browser clients and environments that cannot use HTTP/2 trailers. gRPC-Web requests are automatically
detected and translated to standard gRPC for matching against existing expectations, so no additional configuration or
separate expectations are needed.

### Supported content types

- `application/grpc-web` and `application/grpc-web+proto` — binary gRPC-Web (same length-prefixed framing as standard
  gRPC)
- `application/grpc-web-text` and `application/grpc-web-text+proto` — base64-encoded gRPC-Web (the entire
  request/response body is base64-encoded)

### How it works

When the server receives a request with a gRPC-Web content type:

1.  The request body is decoded (base64-decoded for the `-text` variant) and the content type is translated to
    `application/grpc`
2.  The request is processed through the normal gRPC pipeline — descriptor lookup, protobuf-to-JSON conversion, and
    expectation matching all work unchanged
3.  The response is re-framed as gRPC-Web: the message frame(s) are followed by a trailer frame (flag byte `0x80`)
    containing `grpc-status` and `grpc-message` as ASCII lines in the body, instead of HTTP/2 trailers
4.  For the `-text` variant, the entire response body is base64-encoded

gRPC-Web works over both HTTP/1.1 and HTTP/2, making it suitable for browser-based gRPC clients such as
[grpc-web](https://github.com/nicholasgasior/grpc-web) and [Improbable
grpc-web](https://github.com/nicholasgasior/grpc-web).

### Built-in services via gRPC-Web

The built-in gRPC health check (`/grpc.health.v1.Health/Check`), server reflection, and chaos fault injection all work
transparently via gRPC-Web. No special configuration is needed.

### Connect protocol (connectrpc)

The [Connect protocol](https://connectrpc.com/docs/protocol/) (used by `connectrpc`) is not currently supported. Connect
uses a different framing format (JSON or proto over standard HTTP POST with `application/connect+proto` content type and
trailers in a JSON envelope) that is distinct from gRPC-Web. If you need Connect support, please open a feature request.

## gRPC over HTTP/3

gRPC works over HTTP/3 (QUIC) as well as HTTP/2 — set the `http3Port` configuration property to start the HTTP/3
listener and clients can make gRPC calls over QUIC. **Unary**, **server-streaming**, and **bidirectional-streaming**
gRPC all work over HTTP/3 with the correct trailing-HEADERS `grpc-status` framing. As on the TCP path, bidirectional
streaming requires the `grpcBidiStreamingEnabled=true` flag. Expectations are matched identically regardless of whether
the call arrives over HTTP/2 or HTTP/3 — no separate or HTTP/3-specific expectations are needed.

[HTTP/3](http3.md) has the details of enabling and tuning the HTTP/3 listener.

## gRPC configuration

Each property can be set as a system property (`-Dmockserver.<name>=...` on the server's command line), an
environment variable, or in the properties file ([Configuration](configuration.md)).

### Enable gRPC support

Turn gRPC support on or off. When on and proto descriptors are loaded (with `grpcDescriptorDirectory`,
`grpcProtoDirectory` or the `PUT /mockserver/grpc/descriptors` REST API), the server intercepts gRPC requests,
converts protobuf to JSON, and routes them through the standard expectation matching. Without loaded descriptors,
gRPC interception is not active even when this property is `true` (the built-in health check still answers).

- Type: `boolean`, default `true`
- Java code: `ConfigurationProperties.grpcEnabled(boolean enable)`
- System property: `-Dmockserver.grpcEnabled=...`
- Environment variable: `MOCKSERVER_GRPC_ENABLED=...`
- Property file: `mockserver.grpcEnabled=...`
- Example: `-Dmockserver.grpcEnabled="false"`

### gRPC descriptor directory

A directory of compiled proto descriptor set files (`.dsc` or `.desc`). The server loads every descriptor file in it at
startup and registers their services for gRPC mocking.

Generate descriptor files with `protoc --descriptor_set_out=service.dsc --include_imports service.proto`.

- Type: `string`, default none
- Java code: `ConfigurationProperties.grpcDescriptorDirectory(String directory)`
- System property: `-Dmockserver.grpcDescriptorDirectory=...`
- Environment variable: `MOCKSERVER_GRPC_DESCRIPTOR_DIRECTORY=...`
- Property file: `mockserver.grpcDescriptorDirectory=...`
- Example: `-Dmockserver.grpcDescriptorDirectory="/path/to/descriptors"`

### gRPC proto source directory

A directory of `.proto` source files. The server compiles them at startup with `protoc` and registers their services
for gRPC mocking. It needs `protoc` on the `PATH` (or named by `grpcProtocPath`).

- Type: `string`, default none
- Java code: `ConfigurationProperties.grpcProtoDirectory(String directory)`
- System property: `-Dmockserver.grpcProtoDirectory=...`
- Environment variable: `MOCKSERVER_GRPC_PROTO_DIRECTORY=...`
- Property file: `mockserver.grpcProtoDirectory=...`
- Example: `-Dmockserver.grpcProtoDirectory="/path/to/protos"`

### gRPC protoc path

The path of the `protoc` compiler. Needed only when `grpcProtoDirectory` compiles `.proto` files at startup; if
`protoc` is on the `PATH`, the default works.

This setting is startup-only: set it before the server starts. A `PUT /mockserver/configuration` cannot change it (a
different value is ignored and a warning is logged), so a caller of the control plane cannot choose which program the
server runs.

- Type: `string`, default `"protoc"`
- Java code: `ConfigurationProperties.grpcProtocPath(String path)`
- System property: `-Dmockserver.grpcProtocPath=...`
- Environment variable: `MOCKSERVER_GRPC_PROTOC_PATH=...`
- Property file: `mockserver.grpcProtocPath=...`
- Example: `-Dmockserver.grpcProtocPath="/usr/local/bin/protoc"`

`grpcBidiStreamingEnabled` (default `false`) turns on [bidirectional
streaming](#bidirectional-streaming-rpc-experimental),
and `maxGrpcMessageSize` (default `4194304`) is the largest request message accepted.

---

*Derived from MockServer's documentation, [Mocking gRPC
Services](https://www.mock-server.com/mock_server/grpc_mocking.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
