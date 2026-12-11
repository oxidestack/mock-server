# Postman and Bruno

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/api-collections.md) · [中文](../i18n/zh/guide/api-collections.md) · [Español](../i18n/es/guide/api-collections.md)
<!-- languages:end -->

[Postman](https://www.postman.com/) and [Bruno](https://www.usebruno.com/) can drive mock-server's control plane by
hand: create expectations, verify requests, look at recorded traffic, inject chaos, step through scenarios and reset
the server, one request at a time, from a collection. This page gets you such a collection, and shows the other
direction too: your expectations exported as a collection of the requests they answer.

## A collection of the control plane

### From the server's OpenAPI document

The server describes its own API in an OpenAPI document, and serves it:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml -o mock-server-api.yaml
```

Both tools make a collection from it, a request per endpoint with its parameters and example bodies:

- **Postman**: **Import**, then choose `mock-server-api.yaml`.
- **Bruno**: **Import Collection**, choose *OpenAPI V3 Spec*, then the file.

The document names `http://localhost:1080/` as its server; change the collection's base URL to reach a server
elsewhere. The [API reference](api.md) explains each endpoint, and the same document is in this repository at
`spec/mockserver/mockserver-openapi.yaml`.

### Ready-made collections

Collections generated from the same document, with a worked body and a description on every request, are in the
`mock-server/mockserver-monorepo` repository on GitHub:

- Postman: the collection file in
  [`examples/postman`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/postman). Download it,
  then **Import** it in Postman. Its collection variable `baseUrl` is `http://localhost:1080`.
- Bruno: [`examples/bruno`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno), a folder
  of plain `.bru` files that you can keep in git beside your tests, with no account. Clone the repository, choose
  **Open Collection** in Bruno and pick the folder, then the **Local** environment, whose `baseUrl` is
  `http://localhost:1080`.

Their requests are organised in folders by area:

| Folder | Requests |
| --- | --- |
| expectation | create expectations from JSON, an OpenAPI or Swagger document or a WSDL; suggest them from unmatched requests |
| verify | verify a request or a sequence; compare two requests field by field |
| control | clear, reset, retrieve, status, bind ports, configuration, the clock, the operating mode, cassettes, replay, breakpoints |
| troubleshooting | why requests did not match, per expectation |
| chaos | service, TCP and gRPC chaos, changed while it runs, and scheduled experiments |
| scenario | list, read, set and trigger the state of stateful scenarios |
| drift | read and clear recorded drift |
| files, crud, import | the file store, CRUD data stores, HAR and Postman import |
| oidc, saml, scim, asyncapi, grpc, wasm, pact | the OIDC provider, SAML, SCIM, AsyncAPI brokers, gRPC descriptors and health, WASM rules, Pact export and verification |
| loadgen, slo, contract, llm, mcp, cluster, metrics, audit | load injection, SLOs, contract tests, LLM and MCP mocking, the cluster, metrics, the audit log |

Each request gets this server's answer, which the guide's page for that feature describes.

## A first run

Start the server:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.1
```

Then send, in order, the requests a first test makes; here they are with `curl`, and in the ready-made collections
they are **expectation → create expectation**, **verify → verify a request has been received**, **control → retrieve
recorded requests** and **control → clears all expectations and recorded requests**:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
curl -s http://localhost:1080/inventory/42
curl -s -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "times": { "atLeast": 1 }
}'
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=REQUESTS"
curl -s -X PUT http://localhost:1080/mockserver/clear
```

## Your mocks as a collection

The other way round, the server writes its active expectations as a collection: one request per expectation, the
request its matcher describes, aimed at `{{baseUrl}}`. Hand it to someone who wants to try the mocked API without
reading expectations:

<!-- example-setup
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{"httpRequest": {"method": "GET", "path": "/inventory/42"}, "httpResponse": {"body": "{\"sku\": \"42\", \"inStock\": 3}"}}'
-->

```bash
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=POSTMAN" -o inventory.postman_collection.json
curl -s -X PUT "http://localhost:1080/mockserver/retrieve?type=ACTIVE_EXPECTATIONS&format=BRUNO" -o inventory-bruno.zip
```

The Postman format is a version 2.1 collection; the Bruno format is a zip of a collection folder, with a `local`
environment and one `.bru` file per request (`get-inventory-42.bru`). A matcher's finer points, such as a negated
value or a regular expression for a body, do not carry over into the requests. `format=OPENAPI` writes the same
expectations as an OpenAPI document instead.
