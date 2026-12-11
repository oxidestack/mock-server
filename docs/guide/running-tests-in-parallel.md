# Running tests in parallel

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/running-tests-in-parallel.md) · [中文](../i18n/zh/guide/running-tests-in-parallel.md) · [Español](../i18n/es/guide/running-tests-in-parallel.md)
<!-- languages:end -->

Tests that run at the same time against one server see each other: one test's expectation can answer another test's
request, one test's requests count in another's verification, and a reset in one wipes out the others' setup. This
page shows the three ways to keep parallel tests apart, from the simplest to the most economical.

The examples on this page run two tests of a shop at the same time against one inventory mock. Test A needs item 42 in
stock; test B needs it sold out.

```mermaid
flowchart TD
    accTitle: Two parallel tests share one server through namespaces
    accDescr: Each test's requests carry its namespace header, so each sees only its own expectation for the same path.
    A["Test A sends GET /inventory/42 with namespace test-a"] --> M[mock-server]
    B["Test B sends GET /inventory/42 with namespace test-b"] --> M
    M --> EA["test-a's expectation answers inStock 3"]
    M --> EB["test-b's expectation answers inStock 0"]
```

## Give each test its own server

A server per test, or per test worker, keeps everything apart: expectations, recorded requests, the clock, the stores.
Nothing in the tests needs to change, and a test may reset its server whenever it likes. One server is a single
binary with no runtime to start ([Startup time](startup-time.md)), so this is the default to reach for:

- with [Testcontainers](testcontainers.md), a container per test class, each on a port Docker picks;
- with the binary or the image, one per worker of the test runner (Gradle and Maven forks, `pytest-xdist` workers,
  Jest workers), each on its own port, with the port passed to the worker's tests.

The rest of this page is for when the tests must share one server: the code under test is deployed with one fixed
address, or the server runs for a whole team ([Centralised deployment](centralised-deployment.md)).

## Share a server through namespaces

A **namespace** is a label on an expectation. An expectation with a namespace answers only requests whose
`X-MockServer-Namespace` header carries exactly that label; an expectation without one answers every request. Each
test picks its own label, puts it on its expectations, and makes the code under test send it.

Test A sets up item 42 in stock, under its namespace `test-a`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import org.mockserver.client.MockServerClient;
import org.mockserver.mock.Expectation;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(
    Expectation.when(request().withMethod("GET").withPath("/inventory/42"))
        .withNamespace("test-a")
        .thenRespond(response().withBody("{\"sku\": \"42\", \"inStock\": 3}"))
);
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  namespace: 'test-a',
  httpRequest: { method: 'GET', path: '/inventory/42' },
  httpResponse: { body: JSON.stringify({ sku: '42', inStock: 3 }) },
});
```

**Python**

```python
from mockserver import MockServerClient, Expectation, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.upsert(
    Expectation(
        namespace="test-a",
        http_request=HttpRequest(method="GET", path="/inventory/42"),
        http_response=HttpResponse(body='{"sku": "42", "inStock": 3}'),
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "namespace": "test-a",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

<!-- /tabs -->

Test B does the same for the same path, under `test-b`, with no stock:

```json expectation
{
  "namespace": "test-b",
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 0}" }
}
```

Each test's requests now get its own answer, and a request without the header gets neither:

```bash status=200,200,404
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i http://localhost:1080/inventory/42
```

The code under test has to forward the header: set it in the test on the client the code uses, or have the code pass
on a header it receives from the test. The header's name is the configuration property `matchNamespaceHeader`
([Configuration](configuration.md)), so an existing header of your own, a tenant or trace id, can serve as the label.

### Verify and clean up within a namespace

Recorded requests are not divided by namespace: a verification counts every test's requests. Put the namespace header
in the verification's matcher, and it counts only the requests of that test:

```bash status=202
curl -i -X PUT http://localhost:1080/mockserver/verify -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "X-MockServer-Namespace": ["test-a"] }
  },
  "times": { "atLeast": 1, "atMost": 1 }
}'
```

When the test ends, it removes its own expectations and leaves the others' alone. Never reset a shared server between
tests: a reset removes every test's expectations.

<!-- tabs -->

**Java**

```java
mockServer.clearByNamespace("test-a");
```

**REST API**

```bash
curl -i -X PUT "http://localhost:1080/mockserver/clear?namespace=test-a"
```

<!-- /tabs -->

The JavaScript and Python clients have no call for this; send the request above. A clear by namespace removes that
namespace's expectations only, even with `type=ALL`: recorded requests are not namespaced, so it leaves them. The
namespace can also travel as the `X-MockServer-Namespace` header of the clear request instead of the query parameter;
`PUT /mockserver/retrieve?type=ACTIVE_EXPECTATIONS` takes the same filter, to list one test's expectations.

Test B is untouched, and test A's requests find nothing:

```bash status=200,404
curl -s -i -H 'X-MockServer-Namespace: test-b' http://localhost:1080/inventory/42
curl -s -i -H 'X-MockServer-Namespace: test-a' http://localhost:1080/inventory/42
```

## Share a server through a value in every request

Without namespaces, the same separation comes from any value that is unique to a test and travels in every request
the code under test sends: a session cookie, a correlation id header, a customer id in the path. Each test generates
the value, a UUID for example, and names it in every request matcher of its expectations and verifications. An
expectation for the session `5f0c…` then never matches a request of another session:

```json expectation
{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/42",
    "cookies": { "sessionId": "5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42" }
  },
  "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}
```

```bash
curl -s -b 'sessionId=5f0c2a8e-1b7d-4c39-9e2a-0d6b1f3c7a42' http://localhost:1080/inventory/42
```

Clean up by expectation id, or by a request matcher with the value ([Clearing and
resetting](clearing-and-resetting.md)).

## What parallel tests on one server still share

Namespaces and unique values separate expectations. Everything else is one per server, and parallel tests on it must
leave it alone or agree on it:

- **Recorded requests.** One event log for everyone: a verification without the test's value or header counts other
  tests' requests, and the [debugging](debugging.md) views show everyone's traffic and failed matches mixed together.
  The log holds at most `maxLogEntries` entries; under heavy parallel traffic the oldest go first, and a verification
  with an upper bound (`never`, `atMost`, `exactly`) then fails because it cannot be proven
  ([Verifying requests](verification.md#how-it-works)). Raise the limit for a long, busy run.
- **Reset and clear without a filter**, which remove every test's expectations and requests.
- **The clock** ([Clock control](clock-control.md)), **scenarios** ([Stateful scenarios](stateful-scenarios.md)), the
  [CRUD resources](crud-data-store.md) and the [file store](file-storage.md).
- **Broad matchers.** An expectation without a namespace, or one that matches only on `path("/api")`, answers every
  test's requests. Give each test's expectations the narrowest matchers it can.

A verification that fails only now and then usually has one of three causes: the code under test sends its request in
the background and the test verifies too early (give the verification a `timeout`, [Verifying
requests](verification.md#wait-for-requests-sent-in-the-background)); another test's requests or reset got in; or the
log dropped entries. The server records a request as it handles it, so a request your test has had an answer to is
always there to verify.
