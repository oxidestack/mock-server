# Contract verification with AI

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/ai-verification.md) · [中文](../i18n/zh/guide/ai-verification.md) · [Español](../i18n/es/guide/ai-verification.md)
<!-- languages:end -->

You have an OpenAPI contract and a service, and an assistant that writes or changes the service. Three of the
server's MCP tools tell the assistant, with evidence, whether the service keeps the contract: one checks traffic the
server has already recorded, one sends the service a correct request for every operation, and one sends it broken
ones. The assistant can run them after every change, the way you would run tests.

```mermaid
flowchart TD
    accTitle: Three checks of a service against its OpenAPI contract
    S[OpenAPI contract] --> P[verify_traffic_against_openapi]
    S --> C[run_contract_test]
    S --> R[run_resiliency_test]
    P -->|checks| T[traffic the server recorded]
    C -->|sends valid requests to| U[the running service]
    R -->|sends invalid requests to| U
```

| Check | Tool | Sends requests? | Answers |
| --- | --- | --- | --- |
| Recorded traffic | [`verify_traffic_against_openapi`](mcp-tools.md#verify_traffic_against_openapi) | no | did the requests and responses that went through the server keep the contract? |
| Contract test | [`run_contract_test`](mcp-tools.md#run_contract_test) | one valid request per operation | does the service answer a correct request as the contract says? |
| Resiliency test | [`run_resiliency_test`](mcp-tools.md#run_resiliency_test) | several invalid requests per operation | does the service reject bad input with a 4xx? |

## The contract

The examples check an inventory service against this contract: read an item's stock level, and reserve a quantity
of it, between 1 and 10.

```yaml
openapi: 3.0.3
info:
  title: Inventory
  version: 1.0.0
paths:
  /inventory/{sku}:
    get:
      operationId: getStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      responses:
        "200":
          description: The stock level
          content:
            application/json:
              schema:
                type: object
                required: [sku, inStock]
                properties:
                  sku: { type: string }
                  inStock: { type: integer, minimum: 0 }
              example: { sku: "42", inStock: 3 }
        "404":
          description: Unknown item
  /inventory/{sku}/reservations:
    post:
      operationId: reserveStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [quantity]
              properties:
                quantity: { type: integer, minimum: 1, maximum: 10 }
            example: { quantity: 2 }
      responses:
        "201":
          description: Reserved
          content:
            application/json:
              schema:
                type: object
                required: [reservationId]
                properties:
                  reservationId: { type: string }
              example: { reservationId: r-1 }
        "400":
          description: Invalid quantity
```

Each tool takes the contract as `specUrlOrPayload`: a URL, a path to a file the server can read, or the contract
itself as JSON or YAML text. A path is read by the server, so when it runs in a container the file must be inside the
container; the assistant can always pass the text instead. The examples below save it as `/specs/inventory.yaml`.

## Check recorded traffic

When your tests or your application already send their requests through the server, through a forward expectation or
the proxy, the server holds every request with the response it got. Ask:

> Check that the traffic mock-server recorded keeps the contract in /specs/inventory.yaml.

The assistant calls `verify_traffic_against_openapi`. Each recorded pair is matched to an operation of the contract,
and its request and its response are validated against that operation:

```json
{
  "status": "non_conformant",
  "totalPairs": 3,
  "passed": 1,
  "failed": 2,
  "results": [
    {
      "method": "GET",
      "path": "/inventory/42",
      "matchedOperation": "GET /inventory/{sku}",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/inventory/42/reservations",
      "matchedOperation": "POST /inventory/{sku}/reservations",
      "passed": false,
      "requestErrors": ["request body validation error: 1 error:\n - $.quantity: must have a maximum value of 10"],
      "responseErrors": ["response status code 404 not defined in OpenAPI spec for operation reserveStock - defined response status codes are 201, 400"]
    }
  ]
}
```

(Shortened to two of the three results.) A failing pair lists what is wrong with the request (`requestErrors`) and
with the response (`responseErrors`); a side with nothing wrong is left out. Here the code under test asked to
reserve 20, which the contract forbids, and got a status the contract does not define. `status` is `conformant` when
every pair passes. `method` and `path` narrow the check to part of the traffic:

```json
{ "specUrlOrPayload": "/specs/inventory.yaml", "method": "POST", "path": "/inventory/42/reservations" }
```

This check catches both sides: your code sending requests the contract does not allow, and a real service (when the
server forwards to it) answering in a way the contract does not allow.

## Test a running service

You have just changed the service, which listens on `localhost:8080`. Ask:

> Run a contract test of my service at localhost:8080 against /specs/inventory.yaml.

`run_contract_test` builds one request per operation, from the contract's examples, its defaults, or values generated
from the schemas: path and query parameters, required headers, the body. It sends each to the service and validates
the answer against the operation: status, body schema and required headers.

```json
{
  "status": "failures_detected",
  "totalOperations": 2,
  "passed": 1,
  "failed": 1,
  "results": [
    {
      "operationId": "getStock",
      "method": "GET",
      "path": "/inventory/{sku}",
      "statusCode": 200,
      "passed": false,
      "validationErrors": ["response body validation error: 1 error:\n - $.inStock: is missing but it is required"]
    },
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "statusCode": 201,
      "passed": true
    }
  ]
}
```

The service answered the stock level under a field the contract does not name. `status` is `all_passed` once every
operation passes; `operationId` restricts the test to one operation. Each request has 10 seconds to be answered.

Written contract first, this makes a guardrail for an assistant implementing it: it runs the contract test after each
change and works through the operations that still fail.

## Test how it handles bad input

Ask:

> Run a resiliency test of reserveStock on localhost:8080 against /specs/inventory.yaml.

`run_resiliency_test` starts from the same valid request and breaks it in each way the contract makes possible:

| Mutation | What is sent |
| --- | --- |
| `OMIT_REQUIRED_PATH_PARAM`, `OMIT_REQUIRED_QUERY_PARAM` | the request without a required parameter |
| `OMIT_REQUIRED_BODY_FIELD` | the body without a required field |
| `TYPE_VIOLATION` | a field of the wrong type, such as a string for an integer |
| `NUMERIC_BOUNDARY_VIOLATION` | one below `minimum`, one above `maximum`, where the schema sets them |
| `STRING_LENGTH_BOUNDARY_VIOLATION` | one character short of `minLength`, one past `maxLength`, where the schema sets them |
| `OVERSIZED_STRING_FIELD` | 10,000 characters in a string field with no `maxLength` |
| `MALFORMED_JSON_BODY` | a body that is not JSON |

An answer in the 4xx range is `HANDLED`: the service turned the input away. Anything else, a 2xx, a 5xx, no answer
within 5 seconds or a broken connection, is `UNEXPECTED`. This service accepts every reservation:

```json
{
  "status": "failures_detected",
  "totalMutations": 6,
  "handled": 1,
  "unexpected": 5,
  "operationSummaries": [
    { "operationId": "reserveStock", "method": "POST", "path": "/inventory/{sku}/reservations", "handled": 1, "unexpected": 5 }
  ],
  "results": [
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "mutationType": "NUMERIC_BOUNDARY_VIOLATION",
      "mutationDescription": "numeric boundary violation on field 'quantity' (maximum+1 = 11)",
      "statusCode": 201,
      "classification": "UNEXPECTED"
    }
  ]
}
```

(Shortened to one result of six.) Reserving 11 should have been refused with `400`, and was accepted. `status` is
`all_handled` when every mutation is. You write no negative tests by hand: the contract says what is invalid.

## Keep the endpoint safe

`run_contract_test` and `run_resiliency_test` send requests to whatever address they are given, and so does
`run_mcp_contract_test`. That is their purpose, but it means whoever can call the MCP endpoint can make the server send
requests to any host it can reach. Where the server is reachable beyond your own machine:

- turn on [control plane authentication](control-plane-auth.md) (JWT, mTLS or OIDC), which the MCP endpoint requires
  as the REST API does;
- keep the control plane's port behind a firewall or network policy;
- set [`forwardProxyBlockPrivateNetworks`](configuration.md#block-forwarding-to-private-networks-ssrf-protection), and
  these tools send nothing to a loopback, private or cloud-metadata address: the call returns an error naming the
  blocked address.

Every run is logged at `INFO` with its target, so unexpected outbound traffic shows in the server's log:

```text
MCP run_contract_test sending requests to external target:http://localhost:8080
```

## Without an assistant

The same checks run from the REST API and from CI: [Contract testing](contract-testing.md) has the endpoints, and
[OpenAPI and WSDL](openapi.md) covers mocking a service from its contract.
