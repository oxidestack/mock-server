# Responses

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/response-actions.md) · [中文](../i18n/zh/guide/response-actions.md) · [Español](../i18n/es/guide/response-actions.md)
<!-- languages:end -->

A response action, `httpResponse`, answers a matched request with a response you describe: its status, headers,
cookies and body, how long it takes, and how the connection behaves while it is sent. This page covers each of those,
then the actions that answer as a particular kind of service: an LLM provider, a WebSocket server, a GraphQL server
and a REST resource.

The examples mock the inventory service of [Getting started](getting-started.md): `GET /inventory/42` returns the
stock level of item 42.

## Describe the response

Every field is optional: an empty `httpResponse` answers `200 OK` with no body.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withMethod("GET").withPath("/inventory/42"))
    .respond(
        response()
            .withStatusCode(200)
            .withHeader("Cache-Control", "max-age=60")
            .withCookie("warehouse", "LON")
            .withBody(json("{\"sku\": \"42\", \"inStock\": 3}"))
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({ method: 'GET', path: '/inventory/42' })
  .respond({
    statusCode: 200,
    headers: { 'Cache-Control': ['max-age=60'] },
    cookies: { warehouse: 'LON' },
    body: { type: 'JSON', json: { sku: '42', inStock: 3 } },
  });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/inventory/42")
).respond(
    HttpResponse(
        status_code=200,
        headers={"Cache-Control": ["max-age=60"]},
        cookies={"warehouse": "LON"},
        body=Body.json({"sku": "42", "inStock": 3}),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Cache-Control": ["max-age=60"] },
    "cookies": { "warehouse": "LON" },
    "body": { "type": "JSON", "json": { "sku": "42", "inStock": 3 } }
  }
}'
```

<!-- /tabs -->

```bash
curl -i http://localhost:1080/inventory/42
```

```text
HTTP/1.1 200 OK
Cache-Control: max-age=60
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 35
set-cookie: warehouse=LON

{
  "sku" : "42",
  "inStock" : 3
}
```

A cookie becomes a `Set-Cookie` header. A JSON body gets the `Content-Type` `application/json; charset=utf-8` unless
you set one; a header you set always wins. The server adds `content-length` and `connection` unless
[told otherwise](#shape-the-connection).

### Status and reason phrase

`statusCode` is a whole number from `100` to `999`; `reasonPhrase` replaces the standard phrase of the status line
(HTTP/1.1 only, as HTTP/2 has none):

```json expectation
{
  "httpRequest": { "path": "/inventory/42/reserve" },
  "httpResponse": { "statusCode": 409, "reasonPhrase": "Already Reserved" }
}
```

### Bodies

A `body` is one of:

| Body | JSON | Sent as |
| --- | --- | --- |
| Text | `"body": "3 in stock"`, or `{ "type": "STRING", "string": "...", "contentType": "text/plain; charset=utf-8" }` | the text, in the `contentType`'s character set |
| JSON | `{ "type": "JSON", "json": {...} }`, or a JSON object without `type` | the JSON, with a JSON content type |
| XML | `{ "type": "XML", "xml": "<stock>3</stock>" }` | the XML |
| Binary | `{ "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }` | the decoded bytes |
| A file | `{ "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }` | the file's content, read on each request |

Text in another character set is sent in it when the `Content-Type` header or the body's `contentType` names it, so
`"contentType": "text/plain; charset=utf-16"` sends UTF-16. The same bytes can also be given as a `BINARY` body.

### Serve a file

A `FILE` body reads the file on the server's disk (an absolute path, or one relative to the server's working directory)
each time it answers, so large fixtures stay out of the expectation, and an edited file is served at once. The file is
sent as it is, bytes and all; with a template engine set on the body it is rendered as a
[response template](response-templates.md) first, and the path itself can be a template, so the request picks the
file. A file that cannot be read gets `500` and the message `Error reading file for response body`. The same body
works in a callback's response and a forwarded response's `responseOverride`.

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": { "type": "FILE", "filePath": "/fixtures/item-42.json", "contentType": "application/json" }
  }
}
```

The server also keeps an in-memory file store (`PUT /mockserver/files/store` and its siblings), which tests and
templates read back by name; a `FILE` body reads the disk, not that store ([File storage](file-storage.md)).

### Trailers

`trailers` are headers sent after the body, written as `headers` are. Over HTTP/2 and HTTP/3 they are a trailing
HEADERS frame; over HTTP/1.1 the response is sent chunked, with a `Trailer` header naming them. Some clients read
trailers only when they send `TE: trailers`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/export" },
  "httpResponse": { "body": "sku,inStock\n42,3\n", "trailers": { "X-Checksum": ["9f2c"] } }
}'
curl -i http://localhost:1080/inventory/export
```

```text
HTTP/1.1 200 OK
connection: keep-alive
transfer-encoding: chunked
trailer: X-Checksum

sku,inStock
42,3
X-Checksum: 9f2c
```

## Slow it down

A `delay` holds the response back. A fixed delay has a `timeUnit` (`NANOSECONDS` to `DAYS`) and a `value`:

<!-- tabs -->

**Java**

```java
import java.util.concurrent.TimeUnit;

mockServer
    .when(request().withPath("/inventory/42"))
    .respond(
        response()
            .withBody("{\"sku\": \"42\", \"inStock\": 3}")
            .withDelay(TimeUnit.MILLISECONDS, 800)
    );
```

**JavaScript**

```javascript
await mockServer
  .when({ path: '/inventory/42' })
  .respond({
    body: '{"sku": "42", "inStock": 3}',
    delay: { timeUnit: 'MILLISECONDS', value: 800 },
  });
```

**Python**

```python
from mockserver import Delay

mock_server.when(HttpRequest(path="/inventory/42")).respond(
    HttpResponse(
        body='{"sku": "42", "inStock": 3}',
        delay=Delay(time_unit="MILLISECONDS", value=800),
    )
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "value": 800 }
  }
}'
```

<!-- /tabs -->

Use it to test the code under test's timeouts: a client that gives up after half a second never sees this answer.

```bash
time curl -s http://localhost:1080/inventory/42
```

### Random delays

A `distribution` in place of `value` draws a new delay for every response, for latency that varies as a real
network's does. The sample is never below 0 nor above 24 hours.

| `type` | Fields | Shape |
| --- | --- | --- |
| `UNIFORM` | `min`, `max` | any value between the two, equally likely |
| `LOG_NORMAL` | `median`, `p99` | most near the median, with a long tail of slow ones up to about the 99th percentile; the closest to real API latency |
| `GAUSSIAN` | `mean`, `stdDev` | a bell curve around the mean |

```json expectation
{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "delay": { "timeUnit": "MILLISECONDS", "distribution": { "type": "LOG_NORMAL", "median": 120, "p99": 900 } }
  }
}
```

In Java, `Delay.uniform(unit, min, max)`, `Delay.logNormal(unit, median, p99)` and `Delay.gaussian(unit, mean,
stdDev)`. Every action with a delay takes a distribution: forwards, errors, templates and callbacks too.

### A delay that depends on the request

A delay with `templateType` (`VELOCITY` or `MUSTACHE`) and `template` renders the template against the request, as a
[response template](response-templates.md) is rendered, and waits that many milliseconds. A result that is blank or not
a whole number, or a template that fails, falls back to the delay's `value` and `timeUnit` (zero when absent), so the
response is never lost. This one waits 10 ms per character of the request body:

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/import" },
  "httpResponse": {
    "statusCode": 202,
    "delay": { "templateType": "VELOCITY", "template": "#set($d = $request.body.length() * 10)$d" }
  }
}
```

## Fail a few times, then recover

`recoverAfter` makes a response fail for its first `failTimes` matches and answer normally after that, to test that
the code under test retries. The failing answers are `503 Service Unavailable` unless `failResponse` describes another.
The failures do not use up the expectation's `times`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/42" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "recoverAfter": { "failTimes": 2 }
  }
}'
```

```bash status=503,503,200
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/42
```

With `idempotencyHeader`, each value of that request header gets failures of its own: a retried reservation with the
same `Idempotency-Key` fails, then succeeds, and the next reservation, with a new key, fails again. A request without
the header shares the expectation's own count.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/reserve" },
  "httpResponse": {
    "statusCode": 201,
    "recoverAfter": {
      "failTimes": 1,
      "failResponse": { "statusCode": 429, "headers": { "Retry-After": ["1"] } },
      "idempotencyHeader": "Idempotency-Key"
    }
  }
}
```

`recoverAfter` belongs to responses. A forwarded service that fails and recovers is a chaos profile on the forward
([Chaos testing](chaos-testing.md)); a fixed sequence of different answers is `httpResponses`
([Stateful scenarios](stateful-scenarios.md)), or several expectations with `times`
([Creating expectations](creating-expectations.md#limit-how-often-and-how-long-it-answers)).

## Shape the connection

`connectionOptions` changes how the response travels, to test a client against a server that breaks the rules:

| Field | Effect |
| --- | --- |
| `suppressContentLengthHeader` | no `Content-Length` header |
| `contentLengthHeaderOverride` | this `Content-Length`, whatever the body's length |
| `suppressConnectionHeader` | no `Connection` header |
| `keepAliveOverride` | `true` or `false`: the `Connection` header says `keep-alive` or `close` |
| `closeSocket` | close the connection after the response |
| `closeSocketDelay` | a delay before that close |
| `chunkSize` | send the body in chunks of this many bytes (a dribble) |
| `chunkDelay` | a delay between chunks |

This sends the stock level five bytes at a time, a fifth of a second apart, and closes the connection after it:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/slow" },
  "httpResponse": {
    "body": "{\"sku\": \"42\", \"inStock\": 3}",
    "connectionOptions": {
      "chunkSize": 5,
      "chunkDelay": { "timeUnit": "MILLISECONDS", "value": 200 },
      "closeSocket": true
    }
  }
}'
time curl -s http://localhost:1080/inventory/slow
```

A `Content-Length` larger than the body (`contentLengthHeaderOverride`) leaves the client waiting for bytes that never
come, until the connection closes. To send something that is not a response at all, or to reset the connection, use an
[error action](error-actions.md).

## Build the response from the request

An `httpResponseTemplate` in place of `httpResponse` builds the response with a Velocity or Mustache template that
reads the request: echo an id from the path, copy a header, compute a body.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/[0-9]+" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ \"statusCode\": 200, \"body\": \"stock for {{ request.path }}\" }"
  }
}'
curl -s http://localhost:1080/inventory/7
```

```text
stock for /inventory/7
```

[Response templates](response-templates.md) has the template languages, the request model they read and the helpers
they offer. A template's response obeys the same rules as a literal one; a template that fails, or renders a status
outside `100` to `999`, answers `500` with the reason (`templateFailureAsServerError`, default `true`; with `false`,
the request gets `404` as if nothing matched). `JAVASCRIPT` templates need a JavaScript engine, which this server does
not have: every request such an expectation matches gets `500`, `JAVASCRIPT response template failed: JavaScript
response templates require the GraalJS engine, which is not on the classpath. …`.

## Answer as an LLM provider

An `httpLlmResponse` answers as an LLM API does, from a description of what the model says: its text, tool calls, usage
and stop reason. The server writes the provider's own format: `ANTHROPIC`, `OPENAI` (Chat Completions),
`OPENAI_RESPONSES`, `GEMINI`, `BEDROCK`, `AZURE_OPENAI` or `OLLAMA`. An unknown provider is refused with `400` and the
list of providers.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/v1/messages" },
  "httpLlmResponse": {
    "provider": "ANTHROPIC",
    "model": "claude-sonnet-4",
    "completion": {
      "text": "Item 42 has 3 in stock.",
      "stopReason": "end_turn",
      "usage": { "inputTokens": 42, "outputTokens": 9 }
    }
  }
}'
curl -s -X POST http://localhost:1080/v1/messages -H 'Content-Type: application/json' -d '{}'
```

The same action streams (`"streaming": true`, with `streamingPhysics` for the time to the first token, tokens per
second and jitter), as server-sent events, as NDJSON for Ollama, and as AWS event-stream frames for Bedrock, chosen by
the provider and, for Bedrock, the path. It also answers embeddings that depend only on the input
(`"embedding": { "dimensions": 1536, "deterministicFromInput": true }`), checks structured output against a schema
(`outputSchema`; with `enforceOutputSchema`, a reply that breaks it becomes a `502`), and injects provider errors and
rate-limit quotas (`chaos`). [LLM response mocking](llm-response-mocking.md) has every field, and
[Script a conversation](llm-response-mocking.md#script-a-conversation) covers multi-turn conversations.

## Open a WebSocket

An `httpWebSocketResponse` accepts the request's upgrade to a WebSocket and runs a session on it:

- `messages`: sent to the client as soon as the upgrade is done, each with a `text` and an
  optional `delay`;
- `matchers`: for every frame the client sends, the first entry whose `frameType` (`TEXT`, `BINARY`, `PING`, `PONG`,
  `ANY`) and `textMatcher` (text the frame contains, or equals) match sends its own `responses`. Frames no entry
  matches are ignored.

With both, the messages go first, then the server answers frames. This stock feed greets the client, answers `ping`,
and sends two updates when the client subscribes:

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/ws/stock" },
  "httpWebSocketResponse": {
    "messages": [{ "text": "{\"type\": \"connected\"}" }],
    "matchers": [
      { "frameType": "TEXT", "textMatcher": "ping", "responses": [{ "text": "{\"type\": \"pong\"}" }] },
      {
        "frameType": "TEXT",
        "textMatcher": "subscribe",
        "responses": [
          { "text": "{\"sku\": \"42\", \"inStock\": 3}" },
          { "text": "{\"sku\": \"42\", \"inStock\": 2}", "delay": { "timeUnit": "SECONDS", "value": 1 } }
        ]
      }
    ],
    "closeConnection": false
  }
}
```

The dashboard's composer builds the same action (**WebSocket response**, with its **Bidirectional frame matchers**
panel).

### GraphQL subscriptions

With `subprotocol` set to `graphql-transport-ws` (the legacy `graphql-ws` is accepted too, with the same messages),
the session speaks the GraphQL-over-WebSocket protocol. The client sends `connection_init` and gets `connection_ack`;
it sends `subscribe` with a query, which the server compares with `graphqlSubscriptionFilter` (a
[GraphQL matcher](body-matchers.md#match-a-graphql-query), `selectionSetMatchType` included). A match gets each of
`messages` as a `next` message, its `text` as the `data`, then `complete`; a query that does not match gets `error`.
The client may `complete` a subscription early, and `ping` gets `pong`.

```json expectation
{
  "httpRequest": { "method": "GET", "path": "/graphql" },
  "httpWebSocketResponse": {
    "subprotocol": "graphql-transport-ws",
    "graphqlSubscriptionFilter": {
      "query": "subscription { stockChanged(sku: \"42\") { inStock } }",
      "selectionSetMatchType": "AST_SUBSET"
    },
    "messages": [
      { "text": "{\"stockChanged\": {\"inStock\": 3}}" },
      { "text": "{\"stockChanged\": {\"inStock\": 2}}", "delay": { "timeUnit": "MILLISECONDS", "value": 500 } }
    ]
  }
}
```

```text
→ {"type": "connection_init"}
← {"type": "connection_ack"}
→ {"id": "1", "type": "subscribe", "payload": {"query": "subscription { stockChanged(sku: \"42\") { inStock } }"}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 3}}}}
← {"id": "1", "type": "next", "payload": {"data": {"stockChanged": {"inStock": 2}}}}
← {"id": "1", "type": "complete"}
```

## Build a GraphQL response from a schema

A [GraphQL body matcher](body-matchers.md#match-a-graphql-query) with a `schema` (SDL text or an introspection result),
and an empty `httpResponse`, lets the server build the answer: a `{"data": ...}` with exactly the fields the query
selects, typed as the schema says. Scalars get fixed placeholders (`ID` a number as text, `Int` `0`, `String`
`"string"`, and values for `Float`, `Boolean`, `DateTime` and `JSON`), an enum its first value, a list one element;
aliases, `__typename`, inline fragments and fragment spreads are honoured.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "{ item { sku inStock } }",
      "schema": "type Query { item: Item } type Item { sku: ID inStock: Int name: String }"
    }
  },
  "httpResponse": {}
}'
curl -s -X POST http://localhost:1080/graphql -H 'Content-Type: application/json' -d '{"query": "{ item { sku inStock } }"}'
```

```text
{"data":{"item":{"sku":"1","inStock":0}}}
```

## Serve a REST resource: CRUD simulation

`PUT /mockserver/crud` sets up a whole resource at once, kept in memory, instead of one expectation per method. Given
a `basePath`, the server answers five endpoints:

| Request | Does | Answers |
| --- | --- | --- |
| `GET /api/items` | lists the items | `200` |
| `POST /api/items` | adds an item, giving it an id | `201` |
| `GET /api/items/{id}` | returns one item | `200` |
| `PUT /api/items/{id}` | replaces one item | `200` |
| `DELETE /api/items/{id}` | removes one item | `204` |

`idField` names the id field (default `id`), `idStrategy` makes ids `AUTO_INCREMENT` (1, 2, 3, the default) or `UUID`,
and `initialData` is a list of items to start with:

```bash status=201,201,200
curl -i -X PUT http://localhost:1080/mockserver/crud -d '{
  "basePath": "/api/items",
  "initialData": [{ "id": 1, "sku": "42", "inStock": 3 }]
}'
curl -i -X POST http://localhost:1080/api/items -H 'Content-Type: application/json' -d '{"sku": "7", "inStock": 0}'
curl -i http://localhost:1080/api/items/2
```

Several resources can run side by side, each with its own `basePath`. They are separate from expectations, and a
[reset](clearing-and-resetting.md) removes them. [CRUD data store](crud-data-store.md) covers them in full.

## Reference

The fields of `httpResponse`:

| Field | What it holds | Default |
| --- | --- | --- |
| `statusCode` | `100` to `999` | `200` |
| `reasonPhrase` | the status line's phrase | the standard one |
| `headers` | name to list of values | none |
| `cookies` | name to value, sent as `Set-Cookie` | none |
| `body` | [a body](#bodies) | none |
| `trailers` | name to list of values, sent after the body | none |
| `delay` | `timeUnit` and `value`, a `distribution`, or a `template` | none |
| `connectionOptions` | [how the connection behaves](#shape-the-connection) | none |
| `recoverAfter` | `failTimes`, `failResponse`, `idempotencyHeader` | none |

The other actions on this page: `httpResponseTemplate` ([Response templates](response-templates.md)),
`httpLlmResponse` ([LLM response mocking](llm-response-mocking.md)), `httpWebSocketResponse` (`messages`, `matchers`,
`subprotocol`, `graphqlSubscriptionFilter`, `closeConnection`), and the CRUD resource at `PUT /mockserver/crud`.
