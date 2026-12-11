# Request matchers

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/request-matchers.md) · [中文](../i18n/zh/guide/request-matchers.md) · [Español](../i18n/es/guide/request-matchers.md)
<!-- languages:end -->

A request matcher, the `httpRequest` of an expectation, decides which requests the expectation answers. This page
covers everything but the body: the method and path, path and query parameters, headers and cookies, the connection
and the caller, ways to combine matchers, and OpenAPI operations. The body has a page of its own,
[Matching the request body](body-matchers.md).

Every field of a matcher must match for the request to match; a field you leave out matches anything. The same matcher
selects requests to [verify](verification.md), to [retrieve](debugging.md) and to [clear](clearing-and-resetting.md).

The examples mock the inventory service of [Getting started](getting-started.md): `GET /inventory/{sku}` returns the
stock level of an item, optionally for one warehouse (`?warehouse=LON`).

## Match a path with a parameter in it

Write the variable part of a path as `{name}` and give the values it may take under `pathParameters`. This matcher
answers stock requests for any numeric item number in the London warehouse:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.Parameter.param;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/{sku}")
            .withPathParameters(param("sku", "[0-9]+"))
            .withQueryStringParameters(param("warehouse", "LON"))
    )
    .respond(response().withBody("{\"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'GET',
    path: '/inventory/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
    queryStringParameters: { warehouse: ['LON'] },
  })
  .respond({ body: '{"inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="GET",
        path="/inventory/{sku}",
        path_parameters={"sku": ["[0-9]+"]},
        query_string_parameters={"warehouse": ["LON"]},
    )
).respond(
    HttpResponse(body='{"inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] },
    "queryStringParameters": { "warehouse": ["LON"] }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

<!-- /tabs -->

A numeric item in London matches; a letter code, or no warehouse, does not:

```bash status=200,404,404
curl -i "http://localhost:1080/inventory/42?warehouse=LON"
curl -i "http://localhost:1080/inventory/abc?warehouse=LON"
curl -i http://localhost:1080/inventory/42
```

A `{name}` segment is a parameter only when `pathParameters` names it. Without `pathParameters`, `{` and `}` are part
of the path, compared as text and as a regular expression, so `/inventory/{sku}` then matches only the literal path
`/inventory/{sku}`, and `/v{2}` matches `/vv`. To match one segment that holds several values, such as
`/reports/2026-01-15`, give the whole segment one parameter with a regular expression (`"date": ["[0-9]+-[0-9]+-[0-9]+"]`).

## How values are compared

Wherever a matcher holds a value (the method, the path, a parameter, a header or a cookie, its name or its value), the
value can be written in these forms:

| Form | Example | Matches |
| --- | --- | --- |
| Text | `"LON"` | exactly that text |
| Regular expression | `"[A-Z]{3}"` | text the whole expression matches; the text form is tried too, so plain text needs no escaping |
| Negated, `!` first | `"!LON"` | any value the rest does not match |
| Optional name, `?` first | `"?page"` | a key that may be absent, but must match when present (query parameters, headers, cookies) |
| JSON Schema | `{ "schema": { "type": "integer" } }` | a value the schema accepts (values only, not names) |
| Date-time | `{ "after": "now -1 hours" }` | a value read as a date-time that compares as given ([below](#compare-dates-and-times)) |

The method and the path take the same forms. This matches every method but `GET` on any path outside `/inventory/`:

```json expectation
{
  "httpRequest": { "method": "!GET", "path": "!/inventory/.*" },
  "httpResponse": { "statusCode": 405 }
}
```

A regular expression on the method, `"P(UT|ATCH)"`, matches `PUT` and `PATCH`. To negate a whole matcher rather than
one field, set `"not": true` on the matcher: `{ "not": true, "path": "/inventory/.*" }` matches every request outside
`/inventory/`.

## Match query parameters

`queryStringParameters` maps a name to the values that may appear for it. Names and values take every form above:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "warehouse": ["[A-Z]{3}"],
      "?page": [{ "schema": { "type": "integer", "minimum": 1 } }]
    }
  },
  "httpResponse": { "body": "[{\"sku\": \"42\", \"inStock\": 3}]" }
}
```

Here `warehouse` must be three capital letters, and `page`, when present, a positive whole number. Parameters the
matcher does not name are allowed: `?warehouse=LON&sort=sku` matches.

### One value or every value: `keyMatchStyle`

A parameter can appear more than once (`?warehouse=LON&warehouse=PAR`). By default, `SUB_SET`, a key matches when at
least one of its values matches. With `"keyMatchStyle": "MATCHING_KEY"` every value of the key must match:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "keyMatchStyle": "MATCHING_KEY",
      "warehouse": ["[A-Z]{3}"]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

`?warehouse=LON&warehouse=PAR` matches it; `?warehouse=LON&warehouse=42` does not. `keyMatchStyle` concerns the
values of the keys the matcher names, in either style: parameters it does not name are still allowed. It works the
same in `headers` and `pathParameters`. In Java, wrap the parameters: `new Parameters(param(...)).withKeyMatchStyle(KeyMatchStyle.MATCHING_KEY)`;
in Python, `query_string_parameters_key_match_style="MATCHING_KEY"`.

## Match headers

`headers` works as `queryStringParameters` does, and header names are compared without regard to case:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": {
      "Accept": ["application/json"],
      "X-Trace.*": [""]
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

A regular expression can stand for the name: `X-Trace.*` with an empty value matches any request with a header whose
name starts with `X-Trace`. Some more shapes a header matcher takes:

| Matcher | Matches a request |
| --- | --- |
| `"!Authorization": [".*"]` | with no `Authorization` header: a default `401` for unauthenticated calls |
| `"X-Api-Version": ["!1"]` | with an `X-Api-Version` other than `1` (a request without the header does not match) |
| `"X-Api-Key\|Authorization": [".*"]` | with either header, or both |
| `"Accept": ["accept:application/json"]` | whose `Accept` header [accepts JSON](#content-negotiation-accept) |

### Content negotiation: `Accept`

A header value written `accept:<media type>` matches when the request's `Accept` header finds that media type
acceptable, as a real service negotiating content would: with `q` weights (`q=0` refuses a type) and the `type/*` and
`*/*` wildcards.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "Accept": ["accept:application/json"] }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"inStock\": 3}"
  }
}'
```

`Accept: */*` and `Accept: application/json;q=0.9, text/html` match; `Accept: text/html` and
`Accept: application/json;q=0` do not:

```bash status=200,404,404
curl -i -H 'Accept: */*' http://localhost:1080/inventory/42
curl -i -H 'Accept: text/html' http://localhost:1080/inventory/42
curl -i -H 'Accept: application/json;q=0' http://localhost:1080/inventory/42
```

A value without the `accept:` prefix is compared as any other header value.

## Match cookies

`cookies` maps each cookie name to one value, in any of the forms above. Here the basket needs a session cookie of
eight hex digits; an `ab` cookie may be absent, but when sent it must be `blue`:

```json expectation
{
  "httpRequest": {
    "path": "/basket",
    "cookies": {
      "session": "[0-9a-f]{8}",
      "?ab": "blue"
    }
  },
  "httpResponse": { "body": "{\"items\": []}" }
}
```

## Compare dates and times

A path parameter, query parameter, header, cookie or form field value can be compared as a date-time instead of as
text: give an object with one of `before`, `after` or `equalToDateTime` in place of the value. This matches requests
whose `If-Modified-Since` lies in the past, and whose `from` parameter, written `dd/MM/yyyy`, lies after 1 January 2026:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/changes",
    "headers": { "If-Modified-Since": [{ "before": "now" }] },
    "queryStringParameters": {
      "from": [{ "after": "2026-01-01", "actualFormat": "dd/MM/yyyy" }]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

The expected value is one of:

- `now`, or `now` with an offset: `now -1 hours`, `now +3 days`, `now +1 months 2 days`, or an ISO-8601 period such
  as `now PT30M`. `now` is read on each request from the server's clock, so it follows the
  [clock](clock-control.md) when a test freezes or advances it;
- a date-time in ISO-8601 (`2026-10-21T15:00:00Z`, `2026-10-21T16:00:00+01:00`, `2026-10-21`), RFC 1123
  (`Wed, 21 Oct 2026 15:00:00 GMT`), or epoch seconds or milliseconds.

The request's value may be written in any of those forms, unless `actualFormat` says which. The optional fields:

| Field | What it does | Example |
| --- | --- | --- |
| `actualFormat` | How the request writes the value: a pattern such as `dd/MM/yyyy`, or `iso`, `rfc1123`, `epochSeconds`, `epochMillis`. Impossible dates (30 February) never match | `"dd/MM/yyyy"` |
| `truncateExpected` | Rounds the expected value down: `startOfMinute`, `startOfHour`, `startOfDay`, `first day of month`, `last day of month`, `first day of next month`, `first day of year`, `last day of year`, `first day of next year` | `"startOfDay"` |
| `truncateActual` | Rounds the request's value down, with the same names | `"startOfDay"` |
| `applyTruncationLast` | `true` truncates `now` after adding the offset rather than before | `true` |
| `zone` | The zone for values without an offset, for truncation, and for day, month and year offsets | `"Europe/London"` (default UTC) |
| `not` | `true` inverts the comparison | `true` |

A request value that cannot be read as a date-time never matches, even with `not`. An expected value, format,
truncation or zone the server cannot read is refused when the expectation is created, with a message naming it. A
plain string value is never a date-time matcher: `"before:2026-01-01"` is text. Dates inside a JSON or XML body are
compared with a [JsonPath or XPath body matcher](body-matchers.md#compare-a-date-in-the-body).

## The connection and the caller

### Protocol and TLS

`protocol` matches the protocol the request arrived over: `HTTP_1_1`, `HTTP_2` or `HTTP_3`. The server reads it from
the connection (ALPN for HTTP/2 and HTTP/3), not from a header. `secure` is `true` for a request that arrived over TLS
and `false` for one that did not.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "protocol": "HTTP_2", "secure": true },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

### The client's address

`clientIp` matches the address the request came from: one address (`127.0.0.1`), or a CIDR range (`10.0.0.0/8`,
`2001:db8::/32`), IPv4 or IPv6, with `!` first for any other address. A host name, or a value that is not an address,
is refused when the expectation is created.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "clientIp": "10.0.0.0/8" },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

The address is the TCP peer of the connection. Behind a proxy, load balancer or ingress, that is the proxy's address:
to match the original client there, match its `X-Forwarded-For` header instead. A connection that starts with a PROXY
protocol header, which the server reads when `transparentProxyEnabled` is on ([Configuration](configuration.md)), has
the address that header names, and any client can send one, so treat `clientIp` as a way to route test traffic, not as
access control. An IPv4 client on an IPv6 socket (`::ffff:10.1.2.3`) matches IPv4 ranges. A request whose address is
unknown never matches, not even a negated range; HTTP/3 requests do not carry an address yet. A client on the same
machine that connects to `localhost` may arrive as `::1` rather than `127.0.0.1`.

### The caller's token: JWT claims

`jwt` matches the claims of a JSON Web Token in a request header, by default the `Authorization` header after
`Bearer `. Each claim is text or a regular expression; `issuer`, `audience` and `algorithm` match the `iss` and `aud`
claims and the token's `alg`. `header` and `scheme` read the token from another header or after another prefix.

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "jwt": {
      "claims": { "sub": "checkout-service", "scope": ".*inventory:read.*" },
      "issuer": "https://auth.example.com",
      "algorithm": "RS256"
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

> [!WARNING]
> The token's signature is not checked: this routes test traffic by its claims, it is not authentication.

A request without the header, or with a token that cannot be read, does not match, and causes no error. A claim the
token does not carry does not match, except a negated one (`"role": "!admin"`), which matches a token without that
claim.

### Answer before the body arrives

`"respondBeforeBody": true` on a matcher sends the response as soon as the request's headers have matched, before the
server reads the body, as a server refusing an upload would. The matcher must not test the body, and the action must
be a response or an error. The server closes the connection after the response (the response carries
`Connection: close` unless `keepAliveOverride` or `suppressConnectionHeader` is set, [Responses](response-actions.md#shape-the-connection)),
and reads and discards what remains of the body for up to 5 seconds, so a client that sends the whole body before
reading still gets the answer. This applies to HTTP/1.1; over HTTP/2 the request is matched as usual.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/photo", "respondBeforeBody": true },
  "httpResponse": { "statusCode": 413, "body": "photo too large" }
}
```

## Combine matchers

### Any of several: `anyOf`

An `httpRequest` holding `anyOf`, a list of matchers, matches a request that any one of them matches. They are tried in
order, and each can be any matcher: fields, an OpenAPI operation, an `if`, or another `anyOf`. With `"not": true` beside
it, it matches requests that none of them matches. This answers the old and the new path of the stock endpoint:

```json expectation
{
  "httpRequest": {
    "anyOf": [
      { "method": "GET", "path": "/inventory/42" },
      { "method": "GET", "path": "/v2/stock/42" }
    ]
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

When a request matches none of the entries, the server's explanation of the mismatch names the entry that came closest
(`anyOf.closestBranch`, counted from 0) and its differences ([Troubleshooting matching](troubleshooting-matching.md)).

### If, then, else

An `httpRequest` holding `if`, `then` and an optional `else` matches a request that matches `if` and `then`, or that
does not match `if` and matches `else`. Without `else`, a request that does not match `if` matches. Each branch is any
matcher. This matches a `POST` to the reservation path, and a request with any other method to the stock path:

```json expectation
{
  "httpRequest": {
    "if": { "method": "POST" },
    "then": { "path": "/inventory/42/reserve" },
    "else": { "path": "/inventory/42" }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

## Match the operations of an OpenAPI specification

A matcher can hold an OpenAPI 3 specification instead of fields: `specUrlOrPayload` with the specification, and
optionally `operationId` to match one of its operations (without it, every operation). A request matches when it fits
the operation's method, path, parameters and body as the specification describes them. The specification is any of:

- an `http://` or `https://` URL the server fetches;
- a `file:` URL of a file on the server's disk;
- a path looked up in the server's class path roots (the `mockServer.classPath` setting, then the file system);
- the specification itself, as a JSON object or as a YAML or JSON string.

This one holds the inventory service's specification inline, as YAML, and matches its `getStock` operation (the reset
removes this page's earlier expectations):

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "specUrlOrPayload": "openapi: 3.0.0\ninfo: { title: Inventory, version: \"1\" }\npaths:\n  /inventory/{sku}:\n    get:\n      operationId: getStock\n      parameters:\n        - { name: sku, in: path, required: true, schema: { type: string, pattern: \"^[0-9]+$\" } }\n      responses:\n        \"200\": { description: the stock level }\n",
    "operationId": "getStock"
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

`GET /inventory/42` fits the operation; `GET /inventory/abc` breaks the pattern of `sku`, and `POST` is another
operation:

```bash status=200,404,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/abc
curl -i -X POST http://localhost:1080/inventory/42
```

The server turns the operation into request matchers of the kind this page describes, so verifying, retrieving and
clearing by such a matcher work as for any other, and the [dashboard](dashboard.md) shows them. To create expectations
with example responses for every operation of a specification at once, see [OpenAPI and WSDL](openapi.md).

## Reference

The fields of a request matcher besides the body:

| Field | Matches | Value forms |
| --- | --- | --- |
| `method` | the method | text, regex, `!` |
| `path` | the path, without the query | text, regex, `!` |
| `pathParameters` | the `{name}` segments of `path` | name to list of values; `keyMatchStyle` |
| `queryStringParameters` | the query parameters | name to list of values; `?name`, `!name`; `keyMatchStyle` |
| `headers` | the headers, names in any case | as query parameters; `accept:` values |
| `cookies` | the cookies | name to one value; `?name`, `!name` |
| `body` | the body | [Matching the request body](body-matchers.md) |
| `secure` | TLS or not | `true`, `false` |
| `protocol` | the protocol | `HTTP_1_1`, `HTTP_2`, `HTTP_3` |
| `clientIp` | the client's address | address or CIDR range, `!` |
| `jwt` | the claims of a bearer token | `claims`, `issuer`, `audience`, `algorithm`, `header`, `scheme` |
| `keepAlive` | whether the client asked to keep the connection open | `true`, `false` |
| `respondBeforeBody` | (not a test) answer before reading the body | `true` |
| `not` | inverts the whole matcher | `true` |
| `anyOf`; `if`, `then`, `else` | combinations | lists and objects of matchers |
| `specUrlOrPayload`, `operationId` | OpenAPI operations | a specification and an operation id |

Values of every field but `secure`, `protocol`, `clientIp`, `keepAlive` and the combinations take the
[forms above](#how-values-are-compared): text, regular expression, `!`, and, for parameter, header and cookie values,
JSON Schema and date-time objects.
