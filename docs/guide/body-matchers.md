# Matching the request body

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/body-matchers.md) · [中文](../i18n/zh/guide/body-matchers.md) · [Español](../i18n/es/guide/body-matchers.md)
<!-- languages:end -->

The `body` of a request matcher tests what the request carries: text, JSON, XML, a form, a file upload, binary data
or a GraphQL query. This page shows each kind of body matcher, then how the server reads bodies before it matches
them. The other fields of a matcher are on [Request matchers](request-matchers.md).

The examples mock an order service: the code under test places an order for item 42 with `POST /orders` and a JSON
body, `{"sku": "42", "qty": 2}`.

## Match a JSON body

A JSON body matcher compares the request's body as JSON, not as text: spacing and the order of fields do not matter.
By default it is lenient (`ONLY_MATCHING_FIELDS`): the request may carry fields the matcher does not name.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/orders")
            .withBody(json("{\"sku\": \"42\", \"qty\": 2}"))
    )
    .respond(response().withStatusCode(201).withBody("{\"orderId\": \"o-1001\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'POST',
    path: '/orders',
    body: { type: 'JSON', json: { sku: '42', qty: 2 } },
  })
  .respond({ statusCode: 201, body: '{"orderId": "o-1001"}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="POST", path="/orders", body=Body.json({"sku": "42", "qty": 2}))
).respond(
    HttpResponse(status_code=201, body='{"orderId": "o-1001"}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "qty": 2 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1001\"}" }
}'
```

<!-- /tabs -->

An order with an extra field matches; an order for another item does not:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"qty": 2, "sku": "42", "note": "gift"}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "qty": 2}'
```

> [!IMPORTANT]
> Send JSON with a JSON content type, or none. `curl -d` labels its body `application/x-www-form-urlencoded`, and a
> body labelled as a form is read as a form, so a JSON matcher does not match it.

In the REST API, a `body` that is a JSON object without a `type` is a lenient JSON matcher too:
`"body": { "sku": "42" }`. A `body` that is a string, `"body": "{\"sku\": \"42\"}"`, is a [text matcher](#match-text):
it compares characters, and `{"sku": "42"}` does not match `{"sku":"42"}`. In Java, `withBody("...")` is text and
`withBody(json("..."))` is JSON.

### Strict or lenient: `matchType`

| `matchType` | Objects | Arrays |
| --- | --- | --- |
| `ONLY_MATCHING_FIELDS` (default) | the request may have fields the matcher does not name | each element of the matcher's array must match an element of the request's, in any order; the request's array may have more |
| `STRICT` | the same fields, no more | the same elements, in the same order |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": { "sku": "42", "qty": 2, "lines": [{ "sku": "42" }] },
      "matchType": "STRICT"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

### Placeholders for values you do not know

A value of the matcher's JSON can be a placeholder instead of a literal:

| Placeholder | Matches |
| --- | --- |
| `${json-unit.ignore-element}` | any value, or no field at all |
| `${json-unit.any-string}` | any string |
| `${json-unit.any-number}` | any number |
| `${json-unit.any-boolean}` | `true` or `false` |
| `${json-unit.regex}[A-Z]{3}` | a string the regular expression after it matches |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": {
        "sku": "42",
        "qty": "${json-unit.any-number}",
        "customerId": "${json-unit.any-string}",
        "giftWrap": "${json-unit.ignore-element}",
        "currency": "${json-unit.regex}[A-Z]{3}"
      }
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

A `${json-unit.matches:name}` placeholder names a custom matcher class, which this server cannot load: it never
matches. Use a regular expression placeholder or a [JSON Schema](#match-a-json-schema) instead.

### Numbers written differently

By default `12` and `12.0` are different values. With `"matchNumbersAsStrings": true` numbers are compared by value,
so `12`, `12.0` and `12.00` are equal, which helps when the code under test serialises numbers in its own way:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "price": 12 }, "matchNumbersAsStrings": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

## Match a JSON Schema

A `JSON_SCHEMA` matcher matches a body the schema accepts: use it to accept every valid order rather than one
particular order. The schema is a JSON object or a string holding one.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "qty"],
        "properties": {
          "sku": { "type": "string", "pattern": "^[0-9]+$" },
          "qty": { "type": "integer", "minimum": 1 }
        }
      }
    }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1002\"}" }
}'
```

An order for no items breaks the schema:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 5}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 0}'
```

## Match part of a JSON body: JsonPath

A `JSON_PATH` matcher matches when its expression selects something in the body. This matches orders with a line of
more than ten items, whatever else they hold:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.lines[?(@.qty > 10)]" }
  },
  "httpResponse": { "statusCode": 202, "body": "{\"status\": \"needs approval\"}" }
}
```

## Compare a date in the body

A `JSON_PATH` or `XPATH` matcher with a `dateTime` field compares what the expression selects as a date-time, with the
`before`, `after` and `equalToDateTime` comparisons and optional fields of
[date-time values](request-matchers.md#compare-dates-and-times). This matches orders whose `deliverBy` lies in the
future:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.deliverBy", "dateTime": { "after": "now" } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

- **JsonPath**: one selected value that compares as given is enough (`$.lines[*].deliverBy` may select several). A
  string is read as a date-time as written, a whole number as epoch seconds or milliseconds; any other value is not a
  date-time.
- **XPath**: the expression must select nodes, an element (`/order/deliverBy`) or an attribute (`/order/@deliverBy`),
  and the text of one of them must compare as given. An expression that returns a string or a number, such as
  `string(/order/deliverBy)`, never matches.

A body without the selected value, or whose value is not a date-time, does not match, even with `"not": true` inside
`dateTime`. To match every body that does not satisfy the comparison, including bodies without the value, put
`"not": true` on the body matcher itself.

## Match text

A `STRING` matcher compares the body as text, exactly, or, with `"subString": true`, as text the body contains. A
`REGEX` matcher matches a body the whole regular expression matches.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "STRING", "string": "express", "subString": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "REGEX", "regex": "sku=4[0-9]&.*" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

`contentType` on a `STRING` matcher, such as `"text/plain; charset=utf-16"`, says which character set the expected
text is sent in. The request's own `Content-Type` charset decides how its body is read.

### Similar text: `FUZZY`

A `FUZZY` matcher matches a body similar enough to the expected text, by a normalised Jaro-Winkler similarity from
`0.0` to `1.0`. `threshold` (default `0.8`) is the least similarity that matches: `1.0` needs the same text, `0.0`
matches anything. `"ignoreCase": true` trims and lower-cases both texts first. The result depends only on the two
texts, so it is the same on every run.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/orders/o-1001/note",
    "body": { "type": "FUZZY", "fuzzy": "leave at the back door", "threshold": 0.8 }
  },
  "httpResponse": { "statusCode": 204 }
}'
```

A typo still matches; another instruction does not:

```bash status=204,404
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'leave at the back dor'
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'hand to a neighbour'
```

## Match an XML body

An `XML` matcher compares the body as XML: whitespace between elements does not matter. Two placeholders stand for
values you do not know: `${xmlunit.ignore}` for any content, `${xmlunit.isNumber}` for a number.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML",
      "xml": "<order><sku>42</sku><qty>${xmlunit.isNumber}</qty><note>${xmlunit.ignore}</note></order>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

An `XPATH` matcher matches when its expression selects something, here an order of more than ten:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "XPATH", "xpath": "/order[qty > 10]" }
  },
  "httpResponse": { "statusCode": 202 }
}
```

An `XML_SCHEMA` matcher matches a body the XML Schema accepts:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML_SCHEMA",
      "xmlSchema": "<xs:schema xmlns:xs=\"http://www.w3.org/2001/XMLSchema\"><xs:element name=\"order\"><xs:complexType><xs:sequence><xs:element name=\"sku\" type=\"xs:string\"/><xs:element name=\"qty\" type=\"xs:positiveInteger\"/></xs:sequence></xs:complexType></xs:element></xs:schema>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

The Java client can read the schema from a class path resource (`xmlSchemaFromResource(...)`) and sends its text; other
clients send the text themselves.

## Match a form or a file upload

A `PARAMETERS` matcher reads an `application/x-www-form-urlencoded` body as fields and matches them as
[query parameters](request-matchers.md#match-query-parameters) are matched: fields it does not name are allowed, and
values take the same forms.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "PARAMETERS", "parameters": { "sku": ["42"], "qty": ["[0-9]+"] } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

A `MULTIPART` matcher reads a `multipart/form-data` body, as browsers send uploads, and matches parts by their field
values (`fields`), their file names (`filenames`) and their content types (`partContentTypes`), each a map from the
field name to a list of values, regular expressions and `!` included. Parts it does not name are allowed. This accepts
a PNG photo of item 42 with a caption that starts with `front`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "body": {
      "type": "MULTIPART",
      "fields": { "caption": ["front.*"] },
      "filenames": { "photo": [".*\\.png"] },
      "partContentTypes": { "photo": ["image/png"] }
    }
  },
  "httpResponse": { "statusCode": 201 }
}'
```

```bash status=201,404
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.png;type=image/png'
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.jpg;type=image/jpeg'
```

## Match binary data or a file's content

A `BINARY` matcher compares the body's bytes, given in base64, with `base64Bytes`:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "headers": { "Content-Type": ["image/png"] },
    "body": { "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

A `FILE` body in a matcher, `{ "type": "FILE", "filePath": "/fixtures/order.json" }`, matches a request whose body is
exactly the content of that file on the server's disk.

## Match a GraphQL query

A `GRAPHQL` matcher reads a GraphQL-over-HTTP body (a JSON object with a `query`) and compares the query with spacing,
line breaks and comments normalised, so `{ item(sku: "42") { inStock } }` matches the same query written over several
lines.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "query Stock($sku: ID!) { item(sku: $sku) { inStock } }",
      "operationName": "Stock",
      "variablesSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}"
    }
  },
  "httpResponse": { "body": "{\"data\": {\"item\": {\"inStock\": 3}}}" }
}
```

| Field | What it does |
| --- | --- |
| `query` | The expected query; required |
| `operationName` | The operation's name, as text or a regular expression (`Get.*`) |
| `variablesSchema` | A JSON Schema the request's `variables` must satisfy |
| `selectionSetMatchType` | `NORMALISED_STRING` (default): the whole query, normalised. `AST_EXACT`: the same operation type, name and set of top-level fields, whatever their arguments and sub-fields. `AST_SUBSET`: the matcher's top-level fields are among the request's |
| `fields` | The top-level field names for the `AST_` modes; read from `query` when absent |
| `schema` | A GraphQL schema (SDL or an introspection result): the server builds the response from it ([Responses](response-actions.md#build-a-graphql-response-from-a-schema)) |

Subscriptions over a WebSocket are on [Responses](response-actions.md#open-a-websocket); [GraphQL](graphql.md) covers
GraphQL mocking as a whole.

## Combine and negate body matchers

`"not": true` on any body matcher matches the bodies it does not match. This answers orders without a coupon:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "not": true, "type": "JSON_PATH", "jsonPath": "$.coupon" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

An `ALL_OF` matcher matches when every matcher in `bodyAllOf` matches the same body, each with its own `not`:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "ALL_OF",
      "bodyAllOf": [
        { "type": "JSON_SCHEMA", "jsonSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}" },
        { "type": "JSON_PATH", "jsonPath": "$.shipping[?(@ == 'express')]" }
      ]
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

To match a request when any one of several bodies fits, combine whole request matchers with
[`anyOf`](request-matchers.md#any-of-several-anyof).

## How the server reads a body

**Character set.** A body with a `Content-Type` that names a `charset` is read in that character set. A body without a
`Content-Type` is kept exactly as sent, so it is forwarded and proxied byte for byte. If its bytes are valid UTF-8 it
is read as text, and every text matcher works on it. Otherwise it is binary: a `BINARY` matcher compares its bytes,
text matchers see it decoded as UTF-8, and the recorded request, the dashboard, [response templates](response-templates.md),
callbacks and WASM rules show it as base64. To have such a body read as text in another character set, send a
`Content-Type` with a `charset`, such as `text/plain; charset=ISO-8859-1`.

**Compression.** A body sent with `Content-Encoding` `gzip`, `x-gzip`, `deflate`, `x-deflate`, `snappy` or `zstd` is
decompressed before it is matched, over HTTP/1.1, HTTP/2 and HTTP/3, and through the server's HTTPS (CONNECT) and
SOCKS proxy, so body matchers see what was compressed. A `BINARY` matcher matches either the compressed or the
decompressed bytes. `snappy` takes both the raw block format and the framed format, so the server can stand in for a
Prometheus remote-write receiver:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/api/v1/write",
    "headers": { "Content-Encoding": ["snappy"] }
  },
  "httpResponse": { "statusCode": 204 }
}
```

A body with a list of codings (`gzip, br`), or with a coding the server does not decompress, such as `br`, is matched,
recorded and forwarded as it was sent. When a compressed request is forwarded unchanged, the target receives the bytes
the client sent; when an override, a template or a callback changes the body, the server compresses the new body with
the same `Content-Encoding` (with several `Content-Encoding` headers, the first). The decompressed size is limited by
`maxRequestBodySize` ([Configuration](configuration.md)): a larger body gets `413`, except a `snappy` remote-write body
that declares a larger size, whose connection or stream is closed without an answer. A forwarded request carries the
client's `Accept-Encoding`, less the codings the server cannot decompress, so it can always read the response.

## Reference

Every body matcher has a `type` and may have `"not": true`.

| `type` | Fields | Matches |
| --- | --- | --- |
| `JSON` | `json`, `matchType`, `matchNumbersAsStrings` | the body as JSON ([above](#match-a-json-body)) |
| `JSON_SCHEMA` | `jsonSchema` | a body the schema accepts |
| `JSON_PATH` | `jsonPath`, `dateTime` | a body in which the expression selects something |
| `STRING` | `string`, `subString`, `contentType` | the text, or text it contains |
| `REGEX` | `regex` | text the regular expression matches |
| `FUZZY` | `fuzzy`, `threshold`, `ignoreCase` | similar text |
| `XML` | `xml` | the body as XML, with placeholders |
| `XML_SCHEMA` | `xmlSchema` | a body the schema accepts |
| `XPATH` | `xpath`, `namespacePrefixes`, `dateTime` | a body in which the expression selects something |
| `PARAMETERS` | `parameters` | form fields |
| `MULTIPART` | `fields`, `filenames`, `partContentTypes` | parts of a `multipart/form-data` body |
| `BINARY` | `base64Bytes` | the bytes |
| `FILE` | `filePath` | the content of a file on the server |
| `GRAPHQL` | `query`, `operationName`, `variablesSchema`, `selectionSetMatchType`, `fields`, `schema` | a GraphQL query |
| `ALL_OF` | `bodyAllOf` | every listed matcher |

In Java these are `json(...)`, `jsonSchema(...)`, `jsonPath(...)`, `exact(...)` and `subString(...)`, `regex(...)`,
`xml(...)`, `xmlSchema(...)`, `xpath(...)`, `params(...)`, `binary(...)`; in Python `Body.json`, `Body.json_schema`,
`Body.json_path`, `Body.string`, `Body.regex`, `Body.xml`, `Body.xml_schema`, `Body.xpath`, `Body.parameters`,
`Body.multipart`, `Body.graphql`, `Body.all_of`. Every client can send any of them as the JSON above.
