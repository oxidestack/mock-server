# Contract testing

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/contract-testing.md) · [中文](../i18n/zh/guide/contract-testing.md) · [Español](../i18n/es/guide/contract-testing.md)
<!-- languages:end -->

A contract is only useful while both sides keep it. mock-server checks that in three ways: it drives a running
service with a request for each operation of its OpenAPI specification and checks the answers, it checks the
traffic it has already seen against a specification, and it works with Pact contracts written by consumers.

| You have | You want to know | Use |
| --- | --- | --- |
| an OpenAPI specification and a running service | does the service answer as the specification says? | [Test a service against its specification](#test-a-service-against-its-specification) |
| an OpenAPI specification and recorded traffic | did the requests and answers that went through the server follow it? | [Check recorded traffic](#check-recorded-traffic-against-a-specification) |
| a Pact contract | do my mocks honour it, or can it stand in for the provider? | [Pact](pact.md) |

The examples use an orders service with two operations, `GET /orders/{id}` and `POST /orders`.

## Test a service against its specification

`PUT /mockserver/contractTest` takes the specification and the base URL of the service. For each operation it
builds one example request, sends it, and checks the answer against the operation's declared responses:

```mermaid
sequenceDiagram
    accTitle: A contract test run
    accDescr: The test asks mock-server to run a contract test; mock-server sends one example request per operation to the service and returns a report.
    participant T as Your test or pipeline
    participant M as mock-server
    participant S as Orders service
    T->>M: PUT /mockserver/contractTest, spec and baseUrl
    M->>S: GET /orders/7
    S-->>M: 200, the order
    M->>S: POST /orders, {"sku": "42"}
    S-->>M: 404
    M-->>T: 200, the report: getOrder passed, createOrder failed
```

Here the service under test is the server itself, with an expectation standing in for the orders service's
`GET /orders/{id}`, and nothing for `POST /orders`:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"id\": 7, \"status\": \"shipped\"}"
  }
}'
```

Save the orders service's specification as `orders.yaml` and run the test. The specification travels as a string in
the request body, which `jq` builds here:

```bash
cat > orders.yaml <<'YAML'
openapi: 3.0.0
info: { title: Orders API, version: 1.0.0 }
paths:
  /orders/{id}:
    get:
      operationId: getOrder
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer }, example: 7 }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema:
                type: object
                required: [id, status]
                properties: { id: { type: integer }, status: { type: string } }
  /orders:
    post:
      operationId: createOrder
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { sku: { type: string } }, example: { sku: "42" } }
      responses:
        "201": { description: created }
YAML
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' |
  curl -s -X PUT http://localhost:1080/mockserver/contractTest -d @-
```

The answer is `200` whenever the run completed; `allPassed` says whether the service kept the contract:

```json
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{id}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 404,
    "passed" : false,
    "validationErrors" : [ "response status code 404 not defined in OpenAPI spec for operation createOrder - defined response status codes are 201" ]
  } ]
}
```

Add `"operationId": "getOrder"` to the body to run one operation only.

### From test code

The Java client has `contractTest(spec, baseUrl)`, and `contractTest(spec, baseUrl, operationId)`, which return a
`ContractReport` (`total()`, `passed()`, `failed()`, `allPassed()`, `results()`). Each `ContractResult` splits the
errors into `requestErrors()` and `responseErrors()`, where the REST report has one `validationErrors` list. The other
clients have no helper: send the request as JSON.

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

MockServerClient.ContractReport report =
    mockServer.contractTest("https://orders.example.com/openapi.yaml", "https://orders.example.com");

for (MockServerClient.ContractResult result : report.results()) {
    System.out.println(result.method() + " " + result.path() + (result.passed() ? " passed" : " failed"));
    result.responseErrors().forEach(error -> System.out.println("  " + error));
}
assertTrue(report.allPassed());
```

**JavaScript**

```javascript
const response = await fetch('http://localhost:1080/mockserver/contractTest', {
  method: 'PUT',
  body: JSON.stringify({
    spec: 'https://orders.example.com/openapi.yaml',
    baseUrl: 'https://orders.example.com',
  }),
});
const report = await response.json();
for (const result of report.results) {
  console.log(result.method, result.path, result.passed ? 'passed' : 'failed', result.validationErrors);
}
```

**Python**

```python
import json
import urllib.request

request = urllib.request.Request(
    "http://localhost:1080/mockserver/contractTest",
    data=json.dumps({
        "spec": "https://orders.example.com/openapi.yaml",
        "baseUrl": "https://orders.example.com",
    }).encode(),
    method="PUT",
)
with urllib.request.urlopen(request) as response:
    report = json.load(response)
assert report["allPassed"], report["results"]
```

**REST API**

```sh nocheck
curl -s -X PUT http://localhost:1080/mockserver/contractTest -d '{
  "spec": "https://orders.example.com/openapi.yaml",
  "baseUrl": "https://orders.example.com"
}'
```

<!-- /tabs -->

These name a service the example check cannot reach, which is why it does not run them.

### How the requests are built

For each operation, the path parameters, query parameters, required headers and body come from the specification's
`example` and `examples` values and schema defaults; without them, a value is generated from the schema's type. A path
parameter with neither becomes the text `example`. An operation passes when the answer's status is one it declares
and the body matches that response's schema; the validator's messages are copied into the report as they are.

### Request and answers

| Field | Required | Meaning |
| --- | --- | --- |
| `spec` | yes | The specification: a URL, a path on the server's file system (not the caller's), or the text itself, JSON or YAML, as a string. Also accepted as `specUrlOrPayload`. A JSON object in its place is not read. |
| `baseUrl` | yes | Where the service under test listens: `http://localhost:8080`. |
| `operationId` | no | Run this operation only. |

| Status | Meaning |
| --- | --- |
| `200` | The run completed; read `allPassed`. |
| `400` | No `spec` or `baseUrl`, or a specification that does not parse. The body says which: `{"error":"request body must contain a \"baseUrl\" — the base URL of the service under test"}`. |
| `403` | The `baseUrl` host is blocked by the server's forwarding policy (`forwardProxyBlockPrivateNetworks`, `forwardProxyDeniedHosts`, `forwardProxyAllowedHosts`), as for a forward. |
| `503` | The server is stopping and did not start the run. |

## Check recorded traffic against a specification

`PUT /mockserver/trafficValidate` sends nothing. It takes the requests the server has recorded and the responses it
gave, whether it mocked or proxied them, finds each request's operation in the specification, and checks the request
against the operation's parameters and body schema and the response against its declared responses. Run it after a
test suite, or after a session of proxying real traffic, to learn whether what went over the wire followed the
contract.

With the server's recorded requests cleared, send two requests, one the specification declares and one it does not:

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=log"
curl -s -o /dev/null http://localhost:1080/orders/7
```

```bash status=404
curl -s -o /dev/null http://localhost:1080/orders/7/invoice
```

Then check them against `orders.yaml` from [above](#test-a-service-against-its-specification):

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec }' |
  curl -s -X PUT http://localhost:1080/mockserver/trafficValidate -d @-
```

```json
{
  "totalRequests" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "method" : "GET",
    "path" : "/orders/7",
    "matchedOperation" : "GET /orders/{id}",
    "passed" : true,
    "requestErrors" : [ ],
    "responseErrors" : [ ]
  }, {
    "method" : "GET",
    "path" : "/orders/7/invoice",
    "matchedOperation" : null,
    "passed" : false,
    "requestErrors" : [ "no matching operation found for GET /orders/7/invoice" ],
    "responseErrors" : [ ]
  } ]
}
```

The body takes `spec` alone, read as for a contract test; a specification fetched by URL is subject to the same
forwarding policy. In Java, `mockServer.trafficValidate(spec)` returns the same `ContractReport`.

## Check each request as it arrives

The two endpoints above run as a batch. To check every request at the moment it arrives, and answer one that breaks
the specification with an error, match requests against the specification with an OpenAPI request matcher, or
validate proxied traffic with `--validate-openapi` ([OpenAPI and WSDL](openapi.md)).

## Contracts from consumers: Pact

When the contract is written by the consumer, as a Pact file, the server works from that instead:

| Endpoint | Does |
| --- | --- |
| `PUT /mockserver/pact` | writes a contract from your expectations (`200`) |
| `PUT /mockserver/pact/verify` | checks your expectations against a contract (`202` when they honour it, `406` with the reasons when not, `400` for a body that is not a contract) |
| `PUT /mockserver/pact/import` | turns a contract into expectations (`201` with them, `400` for a body it cannot read, with the message as text) |

A consumer team exports the contract after its tests pass and publishes it to a Pact Broker; the provider team
verifies its service, or its own mocks, against it; and a team that receives a provider's contract imports it to
stub that provider.
[Pact](pact.md) walks through each step, with the rules for matching, provider states and what is exported.

## Where to go next

| To | Read |
| --- | --- |
| export, verify and import Pact contracts | [Pact](pact.md) |
| find where a real service has drifted from your mocks | [Drift detection](drift-detection.md) |
| mock a service from its OpenAPI specification | [OpenAPI and WSDL](openapi.md) |
| every endpoint of the server | [API reference](api.md) |
