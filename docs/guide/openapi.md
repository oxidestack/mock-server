# OpenAPI and WSDL

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/openapi.md) · [中文](../i18n/zh/guide/openapi.md) · [Español](../i18n/es/guide/openapi.md)
<!-- languages:end -->
When a service is described by an OpenAPI specification, you need not write its expectations: give the server the
specification, and it creates one expectation per operation, answering with the specification's examples or with
values generated from its schemas. The same specification can then check what your code sends, and test whether a
real service still keeps to it. A SOAP service's WSDL gives the same start for SOAP.

```mermaid
flowchart TD
    accTitle: What mock-server does with an OpenAPI specification
    S[orders.yaml] --> E[PUT /mockserver/openapi: one expectation per operation]
    S --> V[A request matcher: verify, retrieve, clear by operation]
    S --> C[PUT /mockserver/contractTest: test a running service]
    E --> A[GET /orders/1001 answers the example]
```

The examples use the specification of a small order service. It has two operations: `getOrder`, with two named
examples, and `createOrder`, with none.

## Mock a service from its specification

Save the specification as `orders.yaml`, and send it to `PUT /mockserver/openapi` as `specUrlOrPayload`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.mock.OpenAPIExpectation.openAPIExpectation;

import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(openAPIExpectation(Files.readString(Path.of("orders.yaml"))));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.openAPIExpectation({ specUrlOrPayload: fs.readFileSync('orders.yaml', 'utf8') });
```

**Python**

```python
from pathlib import Path

from mockserver import MockServerClient, OpenAPIExpectation

mock_server = MockServerClient("localhost", 1080)

mock_server.open_api_expectation(OpenAPIExpectation(spec_url_or_payload=Path("orders.yaml").read_text()))
```

**REST API**

```bash status=201
cat > orders.yaml <<'EOF'
openapi: 3.0.3
info:
  title: Orders
  version: "1.0"
paths:
  /orders/{orderId}:
    get:
      operationId: getOrder
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
              examples:
                pending: { value: { id: "1001", status: PENDING } }
                shipped: { value: { id: "1001", status: SHIPPED } }
        "404":
          description: no such order
  /orders:
    post:
      operationId: createOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer]
              properties:
                customer: { type: string }
      responses:
        "201":
          description: the new order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
components:
  schemas:
    Order:
      type: object
      required: [id, status]
      properties:
        id: { type: string }
        status: { type: string, enum: [PENDING, PAID, SHIPPED] }
EOF
jq -n --rawfile spec orders.yaml '{ specUrlOrPayload: $spec }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

<!-- /tabs -->

The server answers `201 Created` with the two expectations it made. Each order now gets the first example:

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

`createOrder` has no example, so its body is generated from the schema: a placeholder for each string, the first
value of an enum, `0` for a number:

```bash
curl -s -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"customer": "c-1001"}'; echo
```

```text
{
  "id" : "some_string_value",
  "status" : "PENDING"
}
```

Each expectation matches with the operation itself, so a request the specification does not allow is not matched. A
new order without its required `customer` gets `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"items": []}'
```

### Where the specification comes from

`specUrlOrPayload` takes the specification, in YAML or JSON, in any of these forms:

| Form | Example |
| --- | --- |
| the text itself, YAML or JSON, as a string | `"openapi: 3.0.3\ninfo: ..."` |
| a JSON object | `{"openapi": "3.0.3", "info": {...}}` |
| an `http` or `https` URL, with or without a `.yaml` or `.json` suffix | `https://api.example.com/v3/api-docs` |
| a file URL or path on the server's machine | `file:/specs/orders.yaml`, `/specs/orders.yaml` |
| a class path location, in the roots of `mockServer.classPath` | `specs/orders.yaml` |

A URL or a path is read by the server, not by the client: in a container, the file must be mounted into it. A class
path location is looked up in the startup property `mockServer.classPath` (`MOCK_SERVER_CLASS_PATH`), directories and
jars in order, then on the file system ([Configuration](configuration.md)).

OpenAPI 3.0 and 3.1 are read, 3.1 with its own constructs: siblings of `$ref`, `type` as a list
(`type: [string, "null"]`) and top-level `webhooks`.

## Choose the response for each operation

`operationsAndResponses` says which operations to mock and with which response. Its keys are `operationId`s; a value
is a status code (`"200"`, `"404"`, `"default"`), or an object with `statusCode` and the `exampleName` to answer with.
Operations it does not name are left out. To answer every order with the `shipped` example:

```bash status=201
jq -n --rawfile spec orders.yaml \
  '{ specUrlOrPayload: $spec, operationsAndResponses: { getOrder: { statusCode: "200", exampleName: "shipped" } } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "SHIPPED"
}
```

This import replaced the first one, so `createOrder` is no longer mocked
([Import again](#import-again-as-the-specification-changes)).
With `"getOrder": "404"`, every order would be unknown.

Without `operationsAndResponses`, every operation is mocked, each with its first response in the specification and
that response's first example. A response's headers are generated from their schemas too.

In Java, `openAPIExpectation(spec, Map.of("getOrder", "404"))`, or `.withOperationsAndResponses(map)`; in Python,
`OpenAPIExpectation(spec_url_or_payload=..., operations_and_responses={...})`; in JavaScript, the
`operationsAndResponses` field.

`contextPathPrefix` (`withContextPathPrefix` in Java) serves the operations under a prefix: with `/api/v1`, `getOrder`
answers `GET /api/v1/orders/1001`.

## Import again as the specification changes

Importing a specification you imported before, from the same URL or file, updates its expectations instead of adding
copies, so a build can import it on every run:

- operations still in the specification are updated with the new response;
- new operations are added;
- operations no longer there, or no longer selected by `operationsAndResponses`, are removed;
- every other expectation is left alone.

Each generated expectation's id is `openapi:<spec>:<operationId>`, where `<spec>` is the specification's title in
lower case (characters other than letters and digits as `_`), `_`, and 16 hexadecimal digits of the SHA-256 of the
specification as given: its URL or path, or the text sent inline. The `getOrder` of this page is
`openapi:orders_6143d3e892dfd0f2:getOrder`. A specification sent inline whose text changes is therefore a new one,
and its expectations are added beside the old ones; send it from a URL or a file to update in place.

## When the specification has problems

A specification that cannot be read (a YAML or JSON syntax error, or a URL, file or class path location that does
not exist) is refused with `400`, which says where:

```text
Unable to load API spec, 1 problem found:

  syntax error (1):
    - line 3, column 1: while scanning for the next token
      found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
       in 'reader', line 3, column 1:
          	title: x
          ^
      hint: YAML does not allow tabs for indentation: replace each tab with spaces
```

A specification that can be read but breaks the OpenAPI rules, with an unresolved `$ref`, a value of the wrong type,
a missing required field, a repeated `operationId` or a path without its leading `/`, still loads. The server logs its
problems as a `WARN`, and the `201` carries the header `x-mockserver-openapi-load-problems` with their number. Add
`includeLoadProblems=true` to get them: the body is then `{"expectations": [...], "loadProblems": [...]}`.

```bash status=201
sed 's|#/components/schemas/Order|#/components/schemas/Ordr|' orders.yaml > broken.yaml
jq -n --rawfile spec broken.yaml '{ specUrlOrPayload: $spec }' \
  | curl -s -X PUT "http://localhost:1080/mockserver/openapi?includeLoadProblems=true" --data-binary @- \
  | jq '.loadProblems[0]'
```

```text
{
  "specIndex": 0,
  "kind": "REF",
  "kindLabel": "unresolved or mistyped $ref",
  "location": "#/paths/~1orders~1{orderId}/get/responses/200/content/application~1json/schema/$ref",
  "description": "$ref target #/components/schemas/Ordr does not exist",
  "hint": "check that the $ref target exists (names are case-sensitive) and that any referenced file can be read"
}
```

A `location` is a JSON pointer into the specification, `~1` standing for `/` and `~0` for `~`; it names the nearest
object the parser reports. `specIndex` counts the specifications in the request from `0`. Not every rule is checked:
a misspelt type such as `type: strin` is not reported. The [Dashboard](dashboard.md)'s OpenAPI import lists the same
problems, and the MCP tool `create_expectation_from_openapi` returns at most 50 of them in `loadProblems`, with
`loadProblemsNotShown` counting the rest.

## Check requests against the specification

An operation of a specification is a request matcher, wherever one is accepted: in an expectation, a verification,
a retrieval or a clear. This verifies that the code under test created at least one order, as the specification
defines the request:

```bash status=202
jq -n --rawfile spec orders.yaml \
  '{ httpRequest: { specUrlOrPayload: $spec, operationId: "createOrder" }, times: { atLeast: 1 } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/verify --data-binary @-
```

Without `operationId`, the matcher accepts a request for any operation. [Creating
expectations](request-matchers.md#match-the-operations-of-an-openapi-specification) has the matcher in every client, and
[Verification](verification.md) the verifications.

## Test a running service against the specification

`PUT /mockserver/contractTest` turns the specification into tests of a real service: for each operation it builds a
request from the specification's examples, sends it to `baseUrl`, and checks the response against the
specification. Here the service is the server itself, mocking from the same specification, so every operation
passes:

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' \
  | curl -s -X PUT http://localhost:1080/mockserver/contractTest --data-binary @-
```

```text
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 2,
  "failed" : 0,
  "allPassed" : true,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{orderId}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 201,
    "passed" : true,
    "validationErrors" : [ ]
  } ]
}
```

The body takes `spec` (or `specUrlOrPayload`), `baseUrl`, whose path, if any, prefixes every operation's, and
optionally `operationId`, to test one operation. A failed operation lists why in `validationErrors`, such as
`response body validation error: 1 error: - $: array found, object expected`. The target is subject to
`forwardProxyBlockPrivateNetworks`, as forwards are ([Configuration](configuration.md)). In Java,
`mockServer.contractTest(spec, baseUrl)` returns the report. [Contract testing](contract-testing.md) covers this in
depth.

## Send the callbacks a specification defines

An operation with `callbacks` gets an after-action that sends each callback request once the response is out, with
a body generated from the callback's schema. The callback URL is a runtime expression resolved against the request,
such as `{$request.body#/callbackUrl}`
([Before and after actions](before-and-after-actions.md#use-values-from-the-request-in-a-webhook)):

```yaml
paths:
  /orders:
    post:
      operationId: createOrder
      # requestBody and responses as above, with a callbackUrl property
      callbacks:
        orderShipped:
          "{$request.body#/callbackUrl}":
            post:
              requestBody:
                content:
                  application/json:
                    schema:
                      type: object
                      properties:
                        event: { type: string }
              responses:
                "200":
                  description: received
```

A new order posted with `"callbackUrl": "http://localhost:8080/hooks/orders"` is answered `201`, and
`POST /hooks/orders` with `{"event": "some_string_value"}` follows. Expressions on the response
(`{$response.body#/...}`) are not resolved: the callback is built from the request. Callbacks are created however the
specification is loaded, including at start-up.

## Generate one response body from a schema

For a single response with a realistic body, a whole specification is more than you need: `generateFromSchema` on a
response takes a JSON Schema, as a string, and the server generates a body that fits it on every request:

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/customers/c-1001" },
  "httpResponse": {
    "generateFromSchema": "{\"type\": \"object\", \"required\": [\"id\", \"tier\"], \"properties\": {\"id\": {\"type\": \"string\"}, \"tier\": {\"type\": \"string\", \"enum\": [\"GOLD\", \"SILVER\"]}, \"orders\": {\"type\": \"array\", \"items\": {\"type\": \"integer\"}}}}"
  }
}'
curl -i http://localhost:1080/customers/c-1001
```

```text
{"id":"some_string_value","tier":"GOLD","orders":[0]}
```

The generator honours `type`, `required`, `enum`, `default`, arrays and nested objects, read with OpenAPI 3.0 rules:
keywords 3.0 lacks, such as `const`, may be ignored, with a `DEBUG` log line. A `body` on the response wins over the
schema; a schema that cannot be read leaves the body empty and is logged. In Java, `withGenerateFromSchema(schema)`;
in Python, `with_generate_from_schema`; in JavaScript, the field.

## Mock a SOAP service from its WSDL

`PUT /mockserver/wsdl` takes a WSDL 1.1 document as XML and creates one expectation per operation of each port. Each
matches `POST` to the path of the port's `soap:address` (or `soap12:address`), told apart from the other operations
by its `SOAPAction` header (SOAP 1.1), the `action` of its `Content-Type` (SOAP 1.2), or, without a declared action,
by the name of the body's operation element. Each answers `200` with an envelope holding an empty
`<OperationResponse/>` in the target namespace:

```bash status=201,200
cat > stock.wsdl <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/stock" targetNamespace="http://example.com/stock" name="StockService">
  <message name="GetStockRequest"/>
  <message name="GetStockResponse"/>
  <portType name="StockPortType">
    <operation name="GetStock">
      <input message="tns:GetStockRequest"/>
      <output message="tns:GetStockResponse"/>
    </operation>
  </portType>
  <binding name="StockBinding" type="tns:StockPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetStock">
      <soap:operation soapAction="http://example.com/stock/GetStock"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="StockService">
    <port name="StockPort" binding="tns:StockBinding">
      <soap:address location="http://legacy.example.com/soap/stock"/>
    </port>
  </service>
</definitions>
EOF
curl -i -X PUT http://localhost:1080/mockserver/wsdl -H 'Content-Type: text/xml' --data-binary @stock.wsdl
curl -i -X POST http://localhost:1080/soap/stock -H 'Content-Type: text/xml' \
  -H 'SOAPAction: "http://example.com/stock/GetStock"' -d '<soapenv:Envelope/>'
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <GetStockResponse xmlns="http://example.com/stock"/>
  </soapenv:Body>
</soapenv:Envelope>
```

The expectation's id is `<service>.<operation>` (`StockService.GetStock`); replace its response with your own through
`PUT /mockserver/expectation` and that id. The WSDL is parsed with DOCTYPEs and external entities refused. The
clients' call is `wsdlExpectation(wsdl)` in Java and JavaScript, `wsdl_expectation(wsdl)` in Python. A WSDL is not a
request matcher, and there is no contract test for it.

## Reference

| Request | Body | Answer |
| --- | --- | --- |
| `PUT /mockserver/openapi` | `{"specUrlOrPayload", "operationsAndResponses"?, "contextPathPrefix"?}`, or a list of them | `201` with the expectations; with `includeLoadProblems=true`, `{"expectations", "loadProblems"}` |
| `PUT /mockserver/contractTest` | `{"spec", "baseUrl", "operationId"?}` | `200` with the report |
| `PUT /mockserver/wsdl` | the WSDL, as XML | `201` with the expectations |

| Field | Meaning |
| --- | --- |
| `specUrlOrPayload` | the specification: text, a JSON object, a URL, a path or a class path location |
| `operationsAndResponses` | `operationId` → status code, or `{"statusCode", "exampleName"}`; only these operations |
| `contextPathPrefix` | a path prefix for every operation |
| `operationId` | in a request matcher: the one operation to match |

To load specifications at start-up, and reload them when they change, see
[Initializing expectations](initializing-expectations.md#load-expectations-from-an-openapi-specification).

## Where to go next

| To | Read |
| --- | --- |
| match requests by operation in every client | [Creating expectations](request-matchers.md#match-the-operations-of-an-openapi-specification) |
| verify the requests your code sent | [Verification](verification.md) |
| validate proxied traffic against a specification | [Contract testing](contract-testing.md) |
| create expectations from HAR, Postman or Pact files | [Importing expectations](importing-expectations.md) |
