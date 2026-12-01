# OpenAPI contract verification with AI

Prove your service honours its OpenAPI contract — and survives bad input — by having your AI assistant run three
checks: validate recorded traffic, contract-test live endpoints, and fuzz them with malformed requests.

![Three AI-assisted verification workflows: passive validation of recorded traffic against OpenAPI, active contract testing of a live service, and resiliency (fuzz) testing with malformed inputs](../../site/src/assets/upstream/mockserver_ai_verification.png)

## Overview

There are three verification workflows:

1. [**Passive verification**](#passive-verification-recorded-traffic) (`verify_traffic_against_openapi`) — validate
   the API calls already recorded by the server against an OpenAPI spec
2. [**Active contract testing**](#active-contract-testing-running-service) (`run_contract_test`) — send example
   requests derived from an OpenAPI spec to a running service and check the responses conform
3. [**Resiliency testing**](#resiliency-testing-error-handling-verification) (`run_resiliency_test`) — send
   deliberately malformed and boundary-case requests to a running service and verify it rejects them gracefully

All tools produce structured per-operation results with pass or fail status and detailed validation errors, making
them suited to AI-assisted development workflows where an agent needs machine-enforceable conformance guardrails.

Each tool takes the spec as `specUrlOrPayload`: a URL, a file path the server can read, or the spec itself, inline
JSON or YAML. The examples below were run against this server with this spec, saved as `/specs/api.yaml`:

```yaml
openapi: 3.0.0
info: {title: Users, version: "1.0"}
paths:
  /api/users:
    get:
      operationId: listUsers
      responses:
        "200":
          description: users
          content:
            application/json:
              schema: {type: array, items: {$ref: '#/components/schemas/User'}}
              example: [{id: 1, name: Alice}]
    post:
      operationId: createUser
      requestBody:
        required: true
        content:
          application/json:
            schema: {$ref: '#/components/schemas/NewUser'}
      responses:
        "201":
          description: created
          content:
            application/json:
              schema: {$ref: '#/components/schemas/User'}
              example: {id: 2, name: Bob}
        "400": {description: bad input}
components:
  schemas:
    NewUser:
      type: object
      required: [name]
      properties:
        name: {type: string, maxLength: 20}
        age: {type: integer, minimum: 0, maximum: 150}
    User:
      type: object
      required: [id, name]
      properties:
        id: {type: integer}
        name: {type: string}
```

## Passive verification: recorded traffic

After capturing traffic through the server (for example through a forwarding proxy), use
[`verify_traffic_against_openapi`](mcp-tools.md#verify_traffic_against_openapi) to check that every recorded
request-response pair conforms to a given OpenAPI specification.

### Workflow

1. Set up the server as a forwarding proxy (using `create_forward_expectation`)
2. Run your application's tests or trigger API calls through the server
3. Call `verify_traffic_against_openapi` with the OpenAPI spec
4. Review the per-pair conformance report

**Example prompt:**

> *"Verify that the traffic recorded by MockServer conforms to our API specification at /specs/api.yaml"*

The AI assistant will use the `verify_traffic_against_openapi` tool:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "verify_traffic_against_openapi",
    "arguments": {
      "specUrlOrPayload": "/specs/api.yaml"
    }
  }
}
```

**Example response (conformant):**

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"status\":\"conformant\",\"totalPairs\":2,\"passed\":2,\"failed\":0,\"results\":[{\"method\":\"GET\",\"path\":\"/api/users\",\"matchedOperation\":\"GET /api/users\",\"passed\":true},{\"method\":\"POST\",\"path\":\"/api/users\",\"matchedOperation\":\"POST /api/users\",\"passed\":true}]}"
      }
    ],
    "isError": false
  }
}
```

**Example response (non-conformant),** the tool result's text shown as JSON:

```json
{
  "status": "non_conformant",
  "totalPairs": 3,
  "passed": 2,
  "failed": 1,
  "results": [
    {
      "method": "GET",
      "path": "/api/users",
      "matchedOperation": "GET /api/users",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/api/users",
      "matchedOperation": "POST /api/users",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/api/users",
      "matchedOperation": "POST /api/users",
      "passed": false,
      "requestErrors": [
        "request body validation error: 1 error:\n - $.name: is missing but it is required"
      ],
      "responseErrors": [
        "response status code 404 not defined in OpenAPI spec for operation createUser - defined response status codes are 201, 400"
      ]
    }
  ]
}
```

A failing pair lists what is wrong with the request (`requestErrors`) and with the response (`responseErrors`); a
side with nothing wrong is left out.

### Filtering

Use the optional `method` and `path` parameters to verify only a subset of the recorded traffic:

```json
{
  "name": "verify_traffic_against_openapi",
  "arguments": {
    "specUrlOrPayload": "/specs/api.yaml",
    "method": "POST",
    "path": "/api/orders"
  }
}
```

## Active contract testing: running service

Use [`run_contract_test`](mcp-tools.md#run_contract_test) to actively test a running service by sending example
requests derived from an OpenAPI spec and validating the responses.

### How it works

1. The tool parses the OpenAPI spec and enumerates all operations
2. For each operation, it builds a representative example request:
   - Path parameters are resolved from spec examples, schema defaults, or generated values
   - Required query parameters and headers are included
   - Request bodies are generated from spec examples or schema-derived values
3. Each request is sent to the specified base URL
4. Each response is validated against the spec (status code, response body schema, required headers)

**Example prompt:**

> *"Run contract tests against my service at localhost:3000 using our OpenAPI spec"*

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "run_contract_test",
    "arguments": {
      "specUrlOrPayload": "/specs/api.yaml",
      "baseUrl": "http://localhost:3000"
    }
  }
}
```

**Example response:**

```json
{
  "status": "all_passed",
  "totalOperations": 2,
  "passed": 2,
  "failed": 0,
  "results": [
    {
      "operationId": "listUsers",
      "method": "GET",
      "path": "/api/users",
      "statusCode": 200,
      "passed": true
    },
    {
      "operationId": "createUser",
      "method": "POST",
      "path": "/api/users",
      "statusCode": 201,
      "passed": true
    }
  ]
}
```

### Filtering by operation

Use the optional `operationId` parameter to test only a specific operation:

```json
{
  "name": "run_contract_test",
  "arguments": {
    "specUrlOrPayload": "/specs/api.yaml",
    "baseUrl": "http://localhost:3000",
    "operationId": "createUser"
  }
}
```

## Resiliency testing: error handling verification

Use [`run_resiliency_test`](mcp-tools.md#run_resiliency_test) to verify that a running service handles malformed input
gracefully. The tool derives a bounded mutation catalogue from each operation in an OpenAPI spec, sends each mutated
request to the service, and classifies the outcome.

### How it works

1. The tool parses the OpenAPI spec and builds a valid example request for each operation (reusing the same logic as
   `run_contract_test`)
2. For each operation, it generates a catalogue of mutations that actually apply:
   - **Omit required path or query parameter**
   - **Omit required request body field**
   - **Type violation** — a string where the schema requires an integer or boolean, etc.
   - **Numeric boundary violation** — minimum−1, maximum+1 (only when the schema defines bounds)
   - **String length violation** — minLength−1, maxLength+1 (only when the schema defines length constraints)
   - **Oversized string field** — a 10,000-character string for string fields without an explicit maxLength
   - **Malformed JSON body** — unparseable JSON
3. Each mutated request is sent to the service
4. Each response is classified:
   - **HANDLED** — the service returned a 4xx response (it rejected the bad input cleanly)
   - **UNEXPECTED** — the service returned 5xx, 2xx, or a connection error (it failed to handle the bad input)

**Example prompt:**

> *"Run a resiliency test against my service at localhost:3000 using our OpenAPI spec to check that it rejects bad
> input properly"*

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "run_resiliency_test",
    "arguments": {
      "specUrlOrPayload": "/specs/api.yaml",
      "baseUrl": "http://localhost:3000"
    }
  }
}
```

**Example response (all handled),** shortened to the first result of seven:

```json
{
  "status": "all_handled",
  "totalMutations": 7,
  "handled": 7,
  "unexpected": 0,
  "operationSummaries": [
    {
      "operationId": "createUser",
      "method": "POST",
      "path": "/api/users",
      "handled": 7,
      "unexpected": 0
    }
  ],
  "results": [
    {
      "operationId": "createUser",
      "method": "POST",
      "path": "/api/users",
      "mutationType": "OMIT_REQUIRED_BODY_FIELD",
      "mutationDescription": "omit required body field 'name'",
      "statusCode": 400,
      "classification": "HANDLED"
    }
  ]
}
```

The seven mutations for `createUser` in the spec above are `OMIT_REQUIRED_BODY_FIELD` (`name`), two
`TYPE_VIOLATION`s (`name`, `age`), two `NUMERIC_BOUNDARY_VIOLATION`s (`age` at −1 and 151),
`STRING_LENGTH_BOUNDARY_VIOLATION` (`name` at 21 characters) and `MALFORMED_JSON_BODY`.

**Example response (failures detected):**

```json
{
  "status": "failures_detected",
  "totalMutations": 7,
  "handled": 3,
  "unexpected": 4,
  "operationSummaries": [
    {
      "operationId": "createUser",
      "method": "POST",
      "path": "/api/users",
      "handled": 3,
      "unexpected": 4
    }
  ],
  "results": [
    {
      "operationId": "createUser",
      "method": "POST",
      "path": "/api/users",
      "mutationType": "TYPE_VIOLATION",
      "mutationDescription": "type violation on field 'age' (expected integer)",
      "statusCode": 500,
      "classification": "UNEXPECTED"
    }
  ]
}
```

### Filtering by operation

Use the optional `operationId` parameter to test only a specific operation:

```json
{
  "name": "run_resiliency_test",
  "arguments": {
    "specUrlOrPayload": "/specs/api.yaml",
    "baseUrl": "http://localhost:3000",
    "operationId": "createUser"
  }
}
```

## Use cases

### Verifying code you just wrote

After implementing a new API endpoint, ask your AI assistant to run a contract test against your local server. The
assistant will derive example requests from the spec and verify your implementation returns conforming responses.

### Continuous conformance checking

After a test run that routes traffic through the server, verify that all recorded request-response pairs conform to
the spec. This catches both request-side issues (your code sending malformed requests) and response-side issues (the
service returning non-conforming responses).

### Spec-first development

Write your OpenAPI spec first, then use `run_contract_test` as a guardrail while implementing. The AI assistant can run
the contract test after each change, telling you exactly which operations still fail and what the validation errors
are.

### Verifying error handling

After implementing an API endpoint, use `run_resiliency_test` to verify that your service rejects bad input with
appropriate 4xx responses rather than crashing with 5xx or silently accepting invalid data. The tool generates
boundary-case and malformed inputs automatically from the spec, so you do not need to write negative test cases by
hand.

## Security considerations

The `run_contract_test` and `run_resiliency_test` tools send HTTP requests to the `baseUrl` provided by the caller.
This is intentional — they are designed to test arbitrary services — but it means an MCP client can direct the server
to make outbound requests to any reachable host.

When the server is exposed beyond localhost, secure the MCP control plane to prevent unauthorised use:

- Enable **control plane JWT authentication** with the `controlPlaneJWTAuthenticationRequired` configuration property
  ([Control plane authentication](configuration.md#control-plane-authentication-configuration)) so that only
  authenticated clients can invoke MCP tools.
- Enable **mutual TLS (mTLS)** on the control plane so that only clients presenting a trusted certificate can connect.
- Restrict network access to the server's control plane port using firewall rules or network policies.

[Blocking forwarding to private networks](configuration.md#block-forwarding-to-private-networks-ssrf-protection) also
stops these tools from reaching a private address: a refused target is sent nothing and the tool returns an error
naming the blocked address.

All outbound requests made by these tools are logged at INFO level, including the target URL, so that unexpected
external traffic is visible in the server's log:

```text
MCP run_contract_test sending requests to external target:http://localhost:3000
```

## Related pages

- [MCP tools](mcp-tools.md) — full parameter documentation for these tools
- [MCP setup](mcp-setup.md) — how to connect your AI assistant to the server
- [Debugging with AI](ai-debugging.md) — using AI assistants to analyse captured traffic
- [Inspecting agent traffic](ai-traffic-inspection.md) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- [OpenAPI for AI](ai-openapi.md) — use the OpenAPI spec as a fallback for AI tools without MCP support

## AI integration — see also

- [MCP setup](mcp-setup.md) — connect Claude Code, Cursor, Windsurf, Cline, or OpenCode to the server's built-in MCP
  endpoint
- [MCP tools](mcp-tools.md) — full documentation of all MCP tools, parameters, and resources
- [Debugging with AI](ai-debugging.md) — workflows for using AI assistants to debug HTTP traffic over MCP
- [Inspecting agent traffic](ai-traffic-inspection.md) — inspect and record LLM and MCP traffic for debugging and
  deterministic replay
- Contract verification with AI (this page) — verify recorded traffic and run contract and resiliency tests against an
  OpenAPI spec
- [OpenAPI for AI](ai-openapi.md) — use the server's OpenAPI spec as a fallback for AI tools without MCP support
- [MCP and A2A mocking](ai-protocol-mocking.md) — mock MCP servers and A2A agents your AI application depends on
- *LLM response mocking* — mock LLM API responses from OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, and Ollama
  with provider-correct formatting, streaming, conversations, and chaos
- [Agent optimisation](ai-optimisation.md) — export a structured optimisation brief from captured LLM traffic covering
  both spend reduction and agent design

---

*Derived from MockServer's documentation, [OpenAPI Contract Verification with AI](https://www.mock-server.com/mock_server/ai_verification.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
