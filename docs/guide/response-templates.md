# Response templates

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/response-templates.md) · [中文](../i18n/zh/guide/response-templates.md) · [Español](../i18n/es/guide/response-templates.md)
<!-- languages:end -->

A fixed response answers every matching request the same way. A **response template** builds the response when the
request arrives, so one expectation can echo an id from the path, return the customer named in the body, stamp a fresh
order number or set an `Expires` header an hour ahead. This page shows how to write one, how to test it before you use
it, and every value and helper a template can read.

```mermaid
flowchart TD
    accTitle: How mock-server answers with a response template
    R[GET /products/42 arrives] --> M[An expectation with httpResponseTemplate matches]
    M --> T[Render the template with the request and the helpers]
    T --> P{Is the output a valid response?}
    P -->|yes| S[Send it]
    P -->|no, or the template failed| E[Answer 500 with the reason]
```

The examples mock a shop's product and order service.

## Echo a value from the request

An expectation answers with a template through `httpResponseTemplate`: a `templateType`, `MUSTACHE` or `VELOCITY`,
and the `template`, whose output is a response written as JSON. This one answers `GET /products/{sku}` for any number,
with that number in the body. The `{sku}` segment is declared under `pathParameters`, which is what makes its value
available to the template:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpTemplate;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/products/{sku}")
            .withPathParameter("sku", "[0-9]+")
    )
    .respond(template(HttpTemplate.TemplateType.MUSTACHE, """
        {
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }"""));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'GET',
    path: '/products/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
  },
  httpResponseTemplate: {
    templateType: 'MUSTACHE',
    template: `{
      'statusCode': 200,
      'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
    }`,
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpTemplate

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/products/{sku}", path_parameters={"sku": ["[0-9]+"]})
).respond(
    HttpTemplate(
        template_type="MUSTACHE",
        template="""{
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }""",
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": {
    "method": "GET",
    "path": "/products/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] }
  },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' } }"
  }
}
EOF
```

<!-- /tabs -->

Each product number now gets its own answer:

```bash
curl -s http://localhost:1080/products/42
```

```text
{
  "sku" : "42",
  "name" : "Product 42"
}
```

The template's output may use single quotes, as here, or double quotes. A `body` written as a JSON object is sent as
JSON, with `Content-Type: application/json`; a `body` written as a string is sent as that text.

## Build a response from the request body

A template can read the body, generate values and set headers. This one answers `POST /orders` with `201`, a new order
id, a `Location` header built from the address the client used, and the customer taken from the JSON body:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "#set($id = \"$uuid\"){ 'statusCode': 201, 'headers': { 'Location': [ '$request.baseUrl/orders/$id' ] }, 'body': { 'id': '$id', 'customer': '$jsonPath.find(\"$.customer\")', 'status': 'PENDING' } }"
  }
}
EOF
```

```bash
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}]}'
```

```text
HTTP/1.1 201 Created
Location: http://localhost:1080/orders/3da98b2a-77e8-496a-ba0e-0f958e0d186f
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 100

{
  "id" : "3da98b2a-77e8-496a-ba0e-0f958e0d186f",
  "customer" : "c-1001",
  "status" : "PENDING"
}
```

`#set($id = "$uuid")` keeps one generated id, so the header and the body carry the same one; `#set($id = $uuid)`
would keep the generator, and each use of `$id` would give a new id. `$jsonPath.find` reads one value of a
JSON body; for more, parse the body with `$json.parse($!request.body)` and walk it
([Velocity](#velocity)).

## Pick an engine

Both engines see the same request and the same helpers. They differ in how much logic they allow:

| | Mustache | Velocity |
| --- | --- | --- |
| A value | `{{ request.path }}` | `$!request.path` |
| A missing value | renders as nothing | renders as written (`$request.pth`), unless written `$!request.pth` |
| Conditions | a section that renders when a value is set or true | `#if`, `#elseif`, `#else` |
| Loops | a section over a list | `#foreach`, ranges `[1..5]` |
| Variables, arithmetic | none | `#set($total = $qty * $price)` |
| A helper with arguments | the argument is the section's content: `{{#strings.uppercase}}abc{{/strings.uppercase}}` | a call: `$strings.uppercase('abc')` |
| Escaping | `{{ }}` escapes HTML (`<` becomes `&lt;`); `{{{ }}}` does not | none |

Choose Mustache for templates that only place values, and Velocity when a template decides or computes.

A template of type `JAVASCRIPT` is accepted, but this server does not run JavaScript: a request it matches is
answered `500` with `JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine,
which is not on the classpath.` Write the template in Mustache or Velocity.

JavaScript templates are not planned; if you need them, say so in [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas) or open an
[issue](https://github.com/oxidestack/mock-server/issues).

## Test a template before you use it

`PUT /mockserver/template/test` renders a template against a sample request without creating an expectation, and
says what came out or where it failed. It renders with the same engines and limits as when serving, changes no
scenario state, and leaves no trace in the event log. Try a template with a typo in it:

```bash
curl -s -X PUT http://localhost:1080/mockserver/template/test --data-binary @- <<'EOF'
{
  "templateType": "VELOCITY",
  "template": "{ 'statusCode': 200, 'body': 'stock for $!request.queryStringParameters.sku[0] in $request.heders.host[0]' }",
  "request": { "method": "GET", "path": "/stock", "queryStringParameters": { "sku": ["42"] } }
}
EOF
```

```text
{
  "templateType" : "VELOCITY",
  "actionType" : "RESPONSE_TEMPLATE",
  "durationMillis" : 0,
  "valid" : true,
  "renderedResponse" : {
    "statusCode" : 200,
    "body" : "stock for 42 in $request.heders.host[0]"
  },
  "warnings" : [ {
    "message" : "$request.heders.host[0] did not resolve, so it was rendered as written (write $!{...} where a missing value should render nothing)",
    "line" : 1,
    "column" : 83
  } ]
}
```

The request body takes `templateType`, `template`, an optional `request` (an expectation's `httpRequest`; without
one, the template sees `GET /`), and an optional `actionType`: `RESPONSE_TEMPLATE` (the default) or
`FORWARD_TEMPLATE`, for a template that builds a request to forward. Path parameters come from an expectation's
matcher, so a dry run has none: give the value as a query parameter or a header while you test.

| Field of the answer | What it says |
| --- | --- |
| `valid` | `true` when the output is a valid response (or request, for a forward template) |
| `renderedResponse`, `renderedRequest` | what the template produced |
| `renderedOutput` | the raw output, when it is not valid; `error.validationErrors` then says why |
| `error` | why the template failed: the engine's `message`, and the `line` and `column` where the engine gives them (Mustache gives a line) |
| `warnings` | probable mistakes that did not fail the template: a Velocity reference rendered as written, a Mustache variable that resolved to nothing (at most 20), a `scenario.set` that a dry run does not apply |
| `timedOut` | `true` when the template ran past its time limit |
| `...Truncated` | `true` when a text was cut: messages at 8 KB, warnings at 1 KB, output at 64 KB |

At most two dry runs run at once; a third gets `429`. With [control plane authentication](control-plane-auth.md) on,
a dry run needs the role that may change expectations, since it runs the template you send. The
[Dashboard](dashboard.md) runs the same test from the template steps of its expectation editor, against a request the
server received, and the MCP tool `test_template` runs it for an AI assistant.

## Keep a template in a file

A long template is easier to edit in a file of its own. `templateFile` names it instead of `template`; the file is
read from the class path roots ([Configuration](configuration.md)) and then from the file system, relative to the
directory the server runs in. When both are set, `template` is used.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "templateFile": "templates/order.vm"
  }
}
```

In a JSON file the server loads at start-up ([Initializing expectations](initializing-expectations.md)), a template
written inline is one JSON string: a line break in it is `\n`. A `templateFile` keeps such templates readable.

### Template a body file

A response whose body is a file (`"type": "FILE"`) can render that file as a template: add `templateType` to the
body. The status and headers stay as written; only the file's content is rendered.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/1001/receipt" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "FILE",
      "filePath": "responses/receipt.json",
      "templateType": "MUSTACHE",
      "contentType": "application/json"
    }
  }
}
```

With `responses/receipt.json` holding `{ "order": "{{ request.path }}" }`, the request gets
`{ "order": "/orders/1001/receipt" }`.

### Choose the file from the request

With `"templatedFilePath": true` as well, the file's path is a template too, rendered with the same engine, so one
expectation serves a different file per request. `GET /customers/alice` gets `responses/alice.json`:

```json
{
  "httpRequest": {
    "method": "GET",
    "path": "/customers/{name}",
    "pathParameters": { "name": ["[a-z0-9_-]+"] }
  },
  "httpResponse": {
    "body": {
      "type": "FILE",
      "filePath": "responses/{{ request.pathParameters.name.0 }}.json",
      "templateType": "MUSTACHE",
      "templatedFilePath": true,
      "contentType": "application/json"
    }
  }
}
```

In Velocity, write the path as `responses/$!{request.pathParameters['name'][0]}.json`: the braces end the expression
before `.json`. In Java, `FileBody.file(path, MediaType.APPLICATION_JSON, TemplateType.MUSTACHE)
.withTemplatedFilePath(true)`; in Python, `Body.file(..., templated_file_path=True)`; in JavaScript, the
`templatedFilePath` field.

Since part of the path comes from the request, the server keeps it inside one directory: the fixed part of
`filePath` before the first template expression, up to its last `/` (`responses/` above). A path that starts with an
expression, or has only `/`, `./` or a drive such as `C:/` before it, is refused. The part the request supplies is
refused when it:

- has a `.` or `..` segment, starts with `/` or has an empty segment (`//`);
- contains `\`, `:` or `%` (Windows paths, drive letters, encoded traversal);
- contains a control or line-separator character;
- leads, through a symbolic link, to a file outside the directory.

A refused path, and a rendered path whose file does not exist, get `500`; the path is logged on the server only.
Without `templatedFilePath`, `filePath` is used as written, even with `{{` or `$` in it. A templated path also
templates the file's content, so use it for text files.

File bodies are read by a small pool of threads of their own, so a slow disk delays only those responses. When more
than 1,000 reads are waiting, a further one is answered `503` with `Retry-After: 1`, and counted in the metric
`mock_server_overload_rejections` with `reason="file_bodies"`.

## Reuse a template with parameters

A template can carry `parameters`, a JSON object it reads as `parameters`. The same template text then serves
several expectations, each with its own values. A value can be text, a number, a boolean, a list or an object.

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "GET", "path": "/promotions" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': '{{ parameters.banner }}: {{#parameters.skus}}{{.}}{{^-last}}, {{/-last}}{{/parameters.skus}}' }",
    "parameters": { "banner": "Winter sale", "skus": ["42", "7"] }
  }
}
EOF
```

```bash
curl -s http://localhost:1080/promotions; echo
```

```text
Winter sale: 42, 7
```

Velocity reads them as `$parameters.banner` and `$parameters.skus[0]`. A template without parameters has no
`parameters` variable: write `$!parameters.banner` in Velocity where a missing value should render nothing. A
template cannot change its parameters. Parameters work in response templates, forward templates, the response
template of an overridden forward, and webhook templates. In Java, set them with `.withParameter("banner", "Winter
sale")` or `.withParameters(map)`; in Python, `parameters` or `with_parameter`; in JavaScript, the `parameters`
field.

## What a template must produce

A response template's output is a response as JSON: the fields of an expectation's `httpResponse`, such as
`statusCode`, `reasonPhrase`, `headers`, `cookies`, `body` and `delay`. A forward template (`httpForwardTemplate`,
[Forwarding](creating-expectations.md)) produces a request in the same way: `method`, `path`, `headers`, `body` and the
rest of an `httpRequest`.

Templates also render where a response is a stream: an `httpSseResponse` or `httpWebSocketResponse` with a
`templateType` renders each event or message against the request, and a gRPC stream response renders each message
that sets one ([Creating expectations](creating-expectations.md)). Webhooks and
[before and after actions](before-and-after-actions.md) render their requests with the same engines.

## When a template fails

A template fails when it does not parse, throws, runs past its time limit, or produces output that is not a valid
response. The request is then answered `500`, with the header `x-mockserver-template-error: true` and a text body that
names the engine and says what went wrong:

```text
MUSTACHE response template rendered output that is not a valid response: 1 error:
 - $.statusCode: string found, integer expected
```

A failure to parse or run gives the engine's message, and where it knows it, the place in your template: `at template
line 1, column 27`. The log records every failure.

The body can quote parts of the template. If the callers of your mock must not see it, start the server with
`templateFailureAsServerError=false` ([Configuration](configuration.md#answer-a-failed-template-with-a-500)): a failed
response template is then answered `404`, as if no expectation had matched; a failed forward template `502`.

**Time limits.** A Velocity template is stopped after `velocityTemplateExecutionTimeout` milliseconds (default
`5000`; `0` for none), checked at each `#foreach` iteration, macro call, `#parse`, `#evaluate` and `#define` block. A
single long call inside a template cannot be stopped part-way, and Mustache, which has no loops of its own, has no
limit ([Configuration](configuration.md#velocity-template-execution-timeout)).

## Reference

### The request

Every template sees the request as `request`:

| Field | Mustache | Velocity | Notes |
| --- | --- | --- | --- |
| method | `{{ request.method }}` | `$!request.method` | |
| path | `{{ request.path }}` | `$!request.path` | |
| path parameter | `{{ request.pathParameters.sku.0 }}` | `$!request.pathParameters.sku[0]` | declared in the matcher's `pathParameters` |
| path regex group | `{{ request.pathGroups.1 }}` | `$!request.pathGroups[1]` | when the path matcher is a regular expression with groups; `0` is the whole match |
| named regex group | `{{ request.namedPathGroups.sku }}` | `$!request.namedPathGroups.sku` | `(?<sku>[0-9]+)` in the path matcher |
| query parameter | `{{ request.queryStringParameters.currency.0 }}` | `$!request.queryStringParameters.currency[0]` | |
| header | `{{ request.headers.host.0 }}` | `$!request.headers.host[0]` | header names in any case; other names exactly |
| cookie | `{{ request.cookies.session }}` | `$!request.cookies.session` | one value per name |
| body | `{{ request.body }}` | `$!request.body` | the body as text; a binary body as base64 |
| body as base64 | `{{ request.bodyAsBase64 }}` | `$!request.bodyAsBase64` | empty without a body |
| form field | `{{ request.formData.name.0 }}` | `$!request.formData.name[0]` | an `application/x-www-form-urlencoded` body |
| multipart part | `{{ request.parts.file.0.filename }}` | `$!request.parts.file[0].filename` | a `multipart/form-data` body |
| scheme | `{{ request.scheme }}` | `$!request.scheme` | `https` over TLS, else `http` |
| host, port | `{{ request.host }}`, `{{ request.port }}` | `$!request.host`, `$!request.port` | from the `Host` header (`:authority` on HTTP/2 and 3); else the local address |
| base URL | `{{ request.baseUrl }}` | `$!request.baseUrl` | scheme and authority, such as `http://shop.example.com` |
| secure | `{{ request.secure }}` | `$!request.secure` | `true` over TLS |
| keep-alive | `{{ request.keepAlive }}` | `$!request.keepAlive` | |
| remote address | `{{ request.remoteAddress }}` | `$!request.remoteAddress` | the TCP peer |
| client certificates | `{{ request.clientCertificateChain }}` | `$!request.clientCertificateChain` | over mutual TLS; each has `issuerDistinguishedName`, `subjectDistinguishedName`, `serialNumber`, `signatureAlgorithmName`, `certificate` |
| request id | `{{ request.id }}` | `$!request.id` | the id the server logs the request under |

- `host`, `port` and `baseUrl` come from the `Host` header, which the client sets: they are client input.
  `X-Forwarded-Host` and `X-Forwarded-Proto` are not read, so behind a proxy that ends TLS the scheme is `http`.
- A multipart part has `name`, `filename`, `contentType`, `headers`, `body` and `bodyAsBase64`; a name can repeat.
  A form or multipart body over 10 MiB, more than 1,000 form fields or more than 100 parts give an empty map and a
  logged warning, which a dry run reports; so does a body that cannot be decoded.
- A body sent without `Content-Type` that is not valid UTF-8 is given as base64; send a `charset` to receive it as
  text.
- The server works these fields out only when a template reads them.

The maps `headers`, `pathParameters`, `queryStringParameters` and `formData` hold a list of values per name;
`cookies` holds one. Besides lookup by name, each map has `entrySet` (entries with `key` and `value`), `values` and
`keySet`:

```text
{{#request.headers.entrySet}}{{ key }}={{ value.0 }} {{/request.headers.entrySet}}
#foreach($name in $request.headers.keySet())$name #end
```

### Generated values

| Variable | Value |
| --- | --- |
| `now_iso_8601` | the time, as `2026-12-01T22:02:38.385516Z` |
| `now_epoch` | the time, in seconds since 1970 |
| `now_rfc_1123` | the time, as `Tue, 1 Dec 2026 22:02:38 GMT` |
| `uuid` | a random UUID |
| `rand_int_10`, `rand_int_100` | a random integer from `0` to `9`, or to `99` |
| `rand_bytes_16`, `_32`, `_64`, `_128` | that many random bytes, base64 encoded |
| `hostname` | the `HOSTNAME` environment variable, else the machine's name |

Each use gives a new value. In Velocity, `#set($id = "$uuid")` keeps one, to use it twice. The times come from the
server's clock, which a test can freeze or move ([Clock control](clock-control.md)). `hostname` is the server's internal
name, such as a pod name: every caller of the expectation sees it.

### Helpers

Helpers are objects with methods, the same in both engines. Velocity calls a method with arguments:
`$strings.uppercase('abc')`. Mustache calls a method without arguments by name, `{{ dates.rfc1123 }}`; where a helper
takes one value, it reads it from a section, as noted below.

#### `strings`

| Method | Result |
| --- | --- |
| `trim(s)`, `capitalize(s)`, `uppercase(s)`, `lowercase(s)` | `capitalize('hello')` → `Hello` |
| `urlEncode(s)`, `urlDecode(s)` | `urlEncode('a=b')` → `a%3Db` |
| `base64Encode(s)`, `base64Decode(s)` | `base64Encode('hello')` → `aGVsbG8=` |
| `substringBefore(s, sep)`, `substringAfter(s, sep)` | `substringAfter('a-b', '-')` → `b` |
| `length(s)`, `contains(s, part)` | `contains('hello', 'ell')` → `true` |
| `replace(s, target, replacement)` | `replace('hello', 'l', 'r')` → `herro` |

#### `jsonTransform`

Works on JSON text, such as `$!request.body`.

| Method | Result |
| --- | --- |
| `merge(a, b)` | `merge('{"a":1}', '{"b":2}')` → `{"a":1,"b":2}`; `b`'s fields win |
| `field(json, name)` | `field('{"name":"test"}', 'name')` → `test` |
| `remove(json, name)` | `remove('{"a":1,"b":2}', 'a')` → `{"b":2}` |
| `arrayAdd(array, element)` | `arrayAdd('[1,2]', '3')` → `[1,2,3]` |
| `sort(array, field)` | `sort('[{"n":"b"},{"n":"a"}]', 'n')` → `[{"n":"a"},{"n":"b"}]` |
| `size(array)` | `size('[1,2,3]')` → `3` |
| `prettyPrint(json)` | the JSON, indented |

#### `dates`

The current time, from the server's clock, or a date you pass. Without a date, a method works on now, in UTC, and
returns text:

| Method | Result |
| --- | --- |
| `format(pattern)` | now in a pattern (`yyyy-MM-dd`), or `iso`, `rfc1123`, `epochSeconds`, `epochMillis` |
| `plusSeconds(n)`, `plusMinutes(n)`, `plusHours(n)`, `plusDays(n)` and the `minus` methods | now moved, as ISO-8601 |
| `epochSeconds()`, `epochMillis()`, `epochSecondsPlus(n)`, `epochSecondsMinus(n)` | now as epoch numbers |
| `rfc1123()` | now in the HTTP date format, for `Expires` or `Last-Modified` |

These take a date and return a date, which has its own methods, so calls chain:
`$dates.parse($!request.headers.date[0]).plusDays(1).startOfDay().rfc1123()`.

| Method | Example |
| --- | --- |
| `now()`, `now(zone)` | `$dates.now('Europe/London').format('HH:mm')` |
| `parse(date)`, `parse(text, pattern)`, `parse(text, pattern, zone)` | `parse('21/10/2026', 'dd/MM/yyyy')` → `2026-10-21T00:00:00Z` |
| `format(date, pattern)`, `format(date, pattern, zone)` | `format('2026-10-21T15:04:05Z', 'HH:mm', 'America/New_York')` → `11:04` |
| `offset(date, amount)` | `offset('2026-10-21T15:04:05Z', '-2 hours')` → `2026-10-21T13:04:05Z`; also periods such as `P1D` |
| `truncate(date, truncation)` | `truncate('2026-10-21T15:04:05Z', 'firstDayOfNextMonth')` → `2026-11-01T00:00:00Z` |
| `withZone(date, zone)` | `withZone('2026-10-21T15:04:05Z', 'Asia/Tokyo')` → `2026-10-22T00:04:05+09:00` |
| `rfc1123(date)` | `rfc1123('2026-10-01T09:00:00Z')` → `Thu, 01 Oct 2026 09:00:00 GMT` |
| `epochSeconds(date)`, `epochMillis(date)` | `epochSeconds('2026-10-21T15:04:05Z')` → `1792595045` |

A returned date has `plusSeconds` … `plusYears` and the `minus` methods, `offset`, the truncations
`startOfSecond`, `startOfMinute`, `startOfHour`, `startOfDay`, `firstDayOfMonth`, `lastDayOfMonth`,
`firstDayOfNextMonth`, `firstDayOfYear`, `lastDayOfYear`, `firstDayOfNextYear` and `truncate(name)`, and the outputs
`format`, `iso`, `rfc1123`, `epochSeconds`, `epochMillis`, `withZone`, `isBefore` and `isAfter`.

- A date is ISO-8601 text (`2026-10-21T15:04:05Z`, `2026-10-21`; read as UTC without an offset), RFC 1123 text,
  epoch seconds or milliseconds (below 100,000,000,000 is seconds), or `now`. Other text needs its
  [pattern](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/time/format/DateTimeFormatter.html#patterns),
  and must be a real date: `2026-02-30` fails.
- A zone is a region (`Europe/London`), an offset (`+01:00`) or `UTC`. A month offset past the end of a month gives
  its last day: 31 January plus one month is 28 February. Month and day names are English.
- An empty or invalid date, pattern, zone, offset or truncation fails the template, with a message that lists what is
  accepted.

Mustache chains methods without arguments, `{{ dates.now.startOfDay.rfc1123 }}`, and passes a date with options in
the section `dates.render`: the date first, then options separated by `|`, applied in order, `format=` last:

```text
{{#dates.render}}now|offset=1 hours|format=rfc1123{{/dates.render}}
{{#dates.render}}2026-10-21T15:04:05Z|truncate=firstDayOfMonth|offset=-1 days{{/dates.render}}
```

The options are `pattern=` (how the date is written), `zone=`, `offset=`, `truncate=` and `format=`. The second line
renders `2026-09-30T00:00:00Z`, the last day of the month before. A value rendered into the section that contains `|`
fails the template.

#### `calc`

| Method | Result |
| --- | --- |
| `randomInt(min, max)` | an integer from `min` to `max`, both included |
| `randomDouble()`, `randomDouble(min, max)` | a decimal from `0.0` to `1.0`, or in the range |
| `abs(n)`, `min(a, b)`, `max(a, b)` | `max(3, 7)` → `7` |
| `round(n, places)`, `ceil(n)`, `floor(n)` | `round(3.14159, 2)` → `3.14`; `ceil(3.1)` → `4.0` |
| `format(n, pattern)` | `format(1234.5, '#,##0.00')` → `1,234.50` |

#### `faker`

Realistic fake data from [DataFaker](https://www.datafaker.net/documentation/providers/): names, addresses,
internet, companies, finance and many more.

| Velocity | Mustache |
| --- | --- |
| `$faker.name().fullName()` | `{{ faker.name.fullName }}` |
| `$faker.internet().emailAddress()` | `{{ faker.internet.emailAddress }}` |
| `$faker.address().city()` | `{{ faker.address.city }}` |
| `$faker.number().numberBetween(1, 100)` | — |
| `$faker.locale('de-DE').name().fullName()` | `{{ faker.locale.de-DE.name.fullName }}` |

A locale is a language (`de`) or a language and country (`de-DE`, `pt-BR`). A country without data falls back to its
language; a language without data gives English and a logged warning, so a locale taken from `Accept-Language` is safe.
`templateFakerSeed` ([Configuration](configuration.md#template-faker-seed)) makes the values repeat from run to run.

#### `crypto`, `regex`, `html`

| Method | Result |
| --- | --- |
| `crypto.md5(s)`, `sha1(s)`, `sha256(s)`, `sha512(s)` | the digest, lower-case hex: `sha256('hello')` → `2cf24dba5f…9824` |
| `crypto.hmacSha256(key, data)` | the signature, lower-case hex |
| `regex.matches(s, pattern)` | `true` when the pattern matches anywhere |
| `regex.replaceAll(s, pattern, replacement)` | `replaceAll('foo123bar', '[0-9]+', 'NUM')` → `fooNUMbar`; `$1` refers to a group |
| `regex.group(s, pattern, n)` | group `n` of the first match: `group('user-42', 'user-([0-9]+)', 1)` → `42`; empty without a match |
| `html.escape(s)`, `html.unescape(s)` | `escape('<a> & <b>')` → `&lt;a&gt; &amp; &lt;b&gt;` |

These take arguments, so they are for Velocity.

#### `csv`, `xpath`, `yaml`

| Method | Result |
| --- | --- |
| `csv.parse(text)` | rows of fields: `parse('a,b\n1,2')` → `[[a, b], [1, 2]]` |
| `csv.row(list)` | one line, quoted where needed: `row(['a', 'b,c'])` → `a,"b,c"` |
| `xpath.evaluate(xml, expression)` | `evaluate('<o><id>42</id></o>', '/o/id')` → `42`; empty when either is invalid |
| `xpath.formatXml(xml)` | the XML indented by two spaces |
| `yaml.toJson(yaml)` | `toJson('name: Bob')` → `{"name":"Bob"}` |
| `yaml.parse(yaml, field)` | a top-level field: `parse('name: Bob', 'name')` → `Bob`; an object or list as JSON |

The XML parser refuses DOCTYPEs and external entities. `formatXml` fails the template on text that is not
well-formed, nesting over 256 levels, or output over four times the input (and over 64 KiB). In Mustache,
`{{#xpath.formatXml}}{{{ request.body }}}{{/xpath.formatXml}}`, with triple braces so the body is not escaped first.

#### `lists`

| Method | Result |
| --- | --- |
| `pickRandom(a, b, …)` or `pickRandom(list)` | one value at random |
| `array(a, b, …)` | the values as a list |
| `arrayJoin(separator, a, b, …)` or `arrayJoin(separator, list)` | `arrayJoin(', ', $lists.array('a', 'b'))` → `a, b` |
| `range(from, to)` | `range(1, 3)` → `[1, 2, 3]`; `range(3, 1)` counts down; a bound may be text from the request |

A list has at most 10,000 values. In Mustache the values are the section's content, separated by `|`:
`{{#lists.pickRandom}}red|green|blue{{/lists.pickRandom}}`, `{{#lists.arrayJoin}}, |a|b|c{{/lists.arrayJoin}}` (the
separator first), and a range in the name: `{{#lists.range.1.5}}{{.}}{{/lists.range.1.5}}`.

#### `jwt`

`$jwt.generate()` gives a JWT signed with RS256 by a key the server generates, with a subject, issuer, audience and
validity times; `$jwt.generate({'sub': 'c-1001'})` sets claims of your own. `$jwt.jwks()` gives the key set to verify
it with. In Mustache, `{{ jwt }}` is a token, and `{{{ jwt.jwks }}}` the key set.

#### `systemValue`

Reads an environment variable, `systemValue.env('APP_REGION')`, or a system property,
`systemValue.property('app.version')`; in Mustache, `{{#systemValue.env}}APP_REGION{{/systemValue.env}}`. Only the
names in `templateSystemValueAllowList` ([Configuration](configuration.md#template-system-value-allow-list)) are read,
exact or as a prefix ending in `*`; the list is empty by default, and any other name gives an empty value (and one
logged warning). The server's own settings (`mockserver.*`, `MOCKSERVER_*`) and the `javax.net.ssl` passwords are
never read. Anyone who can create an expectation, call it or read the log sees the listed values: never list a
secret.

#### `scenario`

`$scenario.get('Order1001')` reads a scenario's state or a captured value, `$scenario.set('Order1001', 'Paid')` moves a
scenario, and `$scenario.matches('Order1001', 'Paid')` tests it; Mustache has `{{#scenario.get}}Order1001{{/scenario.get}}`
([Stateful scenarios](stateful-scenarios.md#carry-a-value-into-a-later-response)).

#### `ext`

Not available: helpers under `ext` come from extensions, which are Java classes, and this server loads none
([divergences](../divergences.md)).

### Mustache

- `{{ name }}` renders a value, HTML-escaped; `{{{ name }}}` renders it as is. A name that does not resolve renders
  as nothing.
- `{{#name}} … {{/name}}` is a **section**: for a list, it renders once per item, with the item as the context; for
  `false`, an empty value or a missing name, not at all; for anything else, once, with it as the context.
- `{{^name}} … {{/name}}` is an **inverted section**: it renders when the name is missing, false, empty or an empty
  list.
- Inside a list: `{{.}}` or `{{ this }}` is the item, `-first` and `-last` are true on the first and last item, and
  `-index` counts from `1`.
- `{{#jsonPath}}$.items{{/jsonPath}}` evaluates a [JsonPath](https://github.com/json-path/JsonPath) on a JSON body;
  the next `{{ jsonPathResult }}` renders a single result, and `{{#jsonPathResult}} … {{/jsonPathResult}}` loops over a
  list.
- `{{#xPath}}/order/id{{/xPath}}` renders the text of an XPath on an XML body.

With the body `{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}, {"sku": "7", "qty": 1}]}`, this line renders
`42x2, 7x1 for c-1001`:

```text
{{#jsonPath}}$.items{{/jsonPath}}{{#jsonPathResult}}{{sku}}x{{qty}}{{^-last}}, {{/-last}}{{/jsonPathResult}} for {{#jsonPath}}$.customer{{/jsonPath}}{{jsonPathResult}}
```

### Velocity

- `$name` renders a value, and a reference that does not resolve as written; `$!name` renders it as nothing.
  `${name}` and `$!{name}` end the name where text follows directly.
- `#set($total = $qty * $price)` sets a variable; `+ - * / %` are arithmetic.
- `#if(cond) … #elseif(cond) … #else … #end`, with `==`, `!=`, `<`, `>`, `&&`, `||` and `!`.
- `#foreach($item in $list) … #end`; inside, `$foreach.hasNext`, `$foreach.count` (from 1) and `$foreach.index`
  (from 0). `[1..5]` is a range.
- `$jsonPath.find('$.customer')` and `$xPath.find('/order/id')` read one value of the body; empty when the path or
  expression does not match.
- Tools: `$json.parse(text)` and `$xml.parse(text)` (with `$xml.find(xpath)`) parse a body to walk,
  `$math` (`$math.pow(2, 3)`, `$math.max(3, 10)`), `$number.format('#0.0', $n)`, `$esc.html(s)`,
  `$display.truncate(s, n)`, `$collection` and `$date`.

This template answers an order with one line per item, or `400` when it has none:

```text
#set($order = $json.parse($!request.body))
#if($order.items.size() > 0)
{ 'statusCode': 200, 'body': '#foreach($item in $order.items)$item.sku x $item.qty#if($foreach.hasNext), #end#end' }
#else
{ 'statusCode': 400, 'body': 'an order needs at least one item' }
#end
```

### Security

A template is code that anyone who can create an expectation can send. It cannot reach the server's internals:
`velocityDisallowClassLoading` is `true` by default, and with `false` the server warns and keeps Velocity templates
sandboxed, as there are no Java classes to load. `velocityDisallowedText` and `mustacheDisallowedText` refuse
templates that contain a text you name
([Configuration](configuration.md#restrict-content-allowed-in-velocity-templates)).
Environment variables and system properties are out of reach except through [`systemValue`](#systemvalue). To stop
untrusted callers from creating templated expectations at all, turn on
[control plane authentication](control-plane-auth.md).

## Where to go next

| To | Read |
| --- | --- |
| carry a value from one request into a later template | [Stateful scenarios](stateful-scenarios.md) |
| send a request before or after answering, built from a template | [Before and after actions](before-and-after-actions.md) |
| freeze the time templates see | [Clock control](clock-control.md) |
| set the time limits and the helpers' settings | [Configuration](configuration.md) |
