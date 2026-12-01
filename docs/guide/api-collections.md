# Postman and Bruno

MockServer publishes collections of its REST control plane for [Postman](https://www.postman.com/) and
[Bruno](https://www.usebruno.com/). This server answers the same API, so both drive it as they are, once pointed at it:
create expectations, verify requests, inspect recorded traffic, inject chaos, drive scenarios, set breakpoints and
manage the server's state, from the API client. Both are generated from MockServer's OpenAPI document, which this
server serves too ([API reference](api.md)).

## Postman

MockServer's Postman collection covers its control-plane endpoints, each request with a worked example body and its
documentation.

### Import the collection

Import it from MockServer's public workspace on the Postman API Network, with
[Run in Postman](https://god.gw.postman.com/run-collection/3256712-63a2d67a-46d6-41fd-a544-0535e7393e7d?action=collection%2Ffork&source=rip_markdown&collection-url=entityId%3D3256712-63a2d67a-46d6-41fd-a544-0535e7393e7d%26entityType%3Dcollection%26workspaceId%3D1739eeee-5da1-4112-86a7-b6c094f2b527),
or by hand:

- download
  [`examples/postman/MockServer.postman_collection.json`](https://github.com/mock-server/mockserver-monorepo/blob/master/examples/postman/MockServer.postman_collection.json)
  from MockServer's repository, then in Postman click **Import** and select the file;
- the collection variable `baseUrl` is `http://localhost:1080` by default: change it to point at your server.

### Quick start

Start the server:

```sh
docker run -d --rm -p 1080:1080 quay.io/oxidestack/mock-server:9.2.0-rc.1
```

A typical first run, folder by folder:

1. **expectation → create expectation** registers a mock endpoint;
2. **verify → verify a request has been received** asserts that the server saw a request;
3. **control → retrieve recorded requests** shows what it received;
4. **control → clears all expectations and recorded requests** resets its state.

The same four requests with `curl`:

```bash
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest" : { "path" : "/some/path" },
  "httpResponse" : { "body" : "some_response_body" }
}'
curl http://localhost:1080/some/path
curl -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest" : { "path" : "/some/path" },
  "times" : { "atLeast" : 1 }
}'
curl -X PUT "http://localhost:1080/mockserver/retrieve?type=requests"
curl -X PUT http://localhost:1080/mockserver/clear
```

## Bruno

MockServer's Bruno collection holds the same requests as the Postman one. Bruno is open source and **git-native**: the
collection is plain `.bru` files in MockServer's repository, so it is versioned with the code and needs no account.

### Open the collection

The collection is in MockServer's repository, at
[`examples/bruno`](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/bruno):

- clone the repository, then in Bruno click **Open Collection** and select the `examples/bruno` folder;
- select the **Local** environment (top right). Its `baseUrl` variable is `http://localhost:1080` by default: change it
  to point at your server.

### Quick start

Start the server as for [Postman](#quick-start), and run the same four requests, in the same folders.

## What the collections cover

The collections are organised into folders by area:

| Folder | What is in it |
| --- | --- |
| expectation | create expectations (from JSON, an OpenAPI or Swagger spec, or a WSDL) and suggest them from unmatched requests |
| verify | verify that a request or a sequence was received; compare two requests field by field |
| control | clear, reset, retrieve, status, bind ports, configuration, the clock, proxy and mock mode, cassettes, replay, and request breakpoints |
| troubleshooting | why requests did not match; per-expectation mismatch debugging |
| chaos | register, list and change service, TCP and gRPC chaos while it runs, and scheduled multi-stage experiments |
| scenario | list, get, set and trigger the state of stateful scenarios |
| drift | retrieve and clear recorded mock drift |
| files, crud, import | the file store, generated CRUD data stores, and HAR and Postman import |
| oidc, saml, scim, asyncapi, grpc, wasm, pact | the OIDC provider, SAML and SCIM, AsyncAPI broker mocking, gRPC descriptors and health, WASM rule modules, and Pact contract export and verification |
| loadgen, slo, contract, llm, mcp, cluster, metrics, audit | load injection, SLOs, contract testing, LLM and MCP mocking, the cluster, metrics and the audit log |

The collections are MockServer's: a request for a feature this server does differently gets this server's answer, as
the guide's page for that feature says. Postman's collection and Bruno's are generated from the same OpenAPI document,
so they hold the same requests.

## From the server's own OpenAPI document

The OpenAPI document both collections are generated from is MockServer's, vendored in this repository
(`spec/mockserver/mockserver-openapi.yaml`), and the server serves it:

```bash
curl -s http://localhost:1080/mockserver/openapi.yaml | sed -n '1,5p'
```

Saved to a file, it imports into Postman (**Import**) and Bruno (**Import Collection**, OpenAPI), each of which makes
a collection from it. The [API reference](api.md) covers the endpoints.

---

*Derived from MockServer's documentation, [Postman](https://www.mock-server.com/where/postman.html) and
[Bruno](https://www.mock-server.com/where/bruno.html), © the MockServer authors, licensed under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and changed for mock-server; the changes are
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
