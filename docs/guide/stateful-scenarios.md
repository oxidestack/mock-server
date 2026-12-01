# Stateful scenarios

Stateful scenarios let you model **multi-step API conversations** where the server's response changes based on prior
interactions. Each scenario is an independent named state machine. Every scenario starts in the `"Started"` state and
advances as expectations match, as a timer fires, or as your test harness pushes it forward via the REST API.

An expectation joins a scenario by setting `scenarioName` (which machine), `scenarioState` (the required current state),
and `newScenarioState` (the state to enter after a match). Expectations without a `scenarioName` match regardless of any
scenario state. Scenarios are independent of each other; all scenario states are cleared when mock-server is
[reset](clearing-and-resetting.md).

Every feature on this page has an example for all of MockServer's clients. MockServer's repository has runnable ones
in
[examples/](https://github.com/mock-server/mockserver-monorepo/tree/master/examples).

| Feature | What it does | Examples |
| --- | --- | --- |
| [State-Machine Scenarios](#state-machine-scenarios) | Gate expectations on named state; advance the machine on match | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) · [Java](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/java/src/test/java/org/mockserver/examples/mockserver) |
| [Capturing & Reusing Request Values](#capturing--reusing-request-values) | Capture a value from one request into scenario state, then read it back in a later response template | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) |
| [Sequential / Cycling Responses](#sequential--cycling-responses) | Return a different response each call from a list: SEQUENTIAL, RANDOM, WEIGHTED, or SWITCH | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) · [JSON](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/json/scenario) |
| [Timed & Triggered Scenario Flows](#timed--triggered-scenario-flows) | Auto-transition after a delay, or jump to any state from a test harness on demand | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) · [Python](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/python/scenario) |
| [Cross-Protocol Scenario Correlation](#cross-protocol-scenario-correlation) | A DNS query, WebSocket connect, gRPC request, or HTTP request can advance a scenario used by any other expectation | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) · [Go](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/go/scenario) |
| [Scenario REST API & Client Helper](#scenario-rest-api--client-helper) | Inspect, set, and trigger scenario state directly via REST or the typed client helpers | [curl](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) |
| Multi-Turn LLM Conversations ([LLM response mocking](llm-response-mocking.md)) | Scenarios power scripted multi-turn agent loops for AI testing | LLM mocking docs ([LLM response mocking](llm-response-mocking.md)) |

## State-Machine scenarios

Register a set of expectations that share a `scenarioName`. Each expectation specifies the state it requires
(`scenarioState`) and the state to enter after it matches (`newScenarioState`). The scenario starts in `"Started"` and
advances as the matching expectation is used. This lets you model realistic multi-step API conversations —
authentication flows, order lifecycles, retry sequences, and pagination — without any custom scripting.

### Login flow — GET /profile returns 401 until POST /login advances the scenario to LoggedIn

Three expectations share the `LoginFlow` scenario. The POST /login expectation matches only in the `Started` state,
returns a token, and advances the scenario to `LoggedIn` (with `times.remainingTimes: 1` so it fires exactly once). The
GET /profile expectations are gated on the current state and return a different response before and after login.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import org.mockserver.matchers.Times;

mockServerClient
    .when(request().withMethod("POST").withPath("/login"), Times.exactly(1))
    .withScenarioName("LoginFlow")
    .withScenarioState("Started")
    .withNewScenarioState("LoggedIn")
    .respond(response().withStatusCode(200).withBody(json("{\"token\":\"abc123\"}")));

mockServerClient
    .when(request().withMethod("GET").withPath("/profile"))
    .withScenarioName("LoginFlow")
    .withScenarioState("LoggedIn")
    .respond(response().withStatusCode(200).withBody(json("{\"name\":\"Alice\"}")));

mockServerClient
    .when(request().withMethod("GET").withPath("/profile"))
    .withScenarioName("LoginFlow")
    .withScenarioState("Started")
    .respond(response().withStatusCode(401).withBody(json("{\"error\":\"Not authenticated\"}")));
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var client = mockServerClient('localhost', 1080);

await client.mockAnyResponse([
    {
        httpRequest: { method: 'POST', path: '/login' },
        httpResponse: { statusCode: 200, body: JSON.stringify({ token: 'abc123' }) },
        scenarioName: 'LoginFlow',
        scenarioState: 'Started',
        newScenarioState: 'LoggedIn',
        times: { remainingTimes: 1, unlimited: false }
    },
    {
        httpRequest: { method: 'GET', path: '/profile' },
        httpResponse: { statusCode: 200, body: JSON.stringify({ name: 'Alice' }) },
        scenarioName: 'LoginFlow',
        scenarioState: 'LoggedIn'
    },
    {
        httpRequest: { method: 'GET', path: '/profile' },
        httpResponse: { statusCode: 401, body: JSON.stringify({ error: 'Not authenticated' }) },
        scenarioName: 'LoginFlow',
        scenarioState: 'Started'
    }
]);
```

**Python**

```python
from mockserver import Expectation, HttpRequest, HttpResponse, MockServerClient, Times

client = MockServerClient('localhost', 1080)

client.upsert(
    Expectation(
        http_request=HttpRequest(method='POST', path='/login'),
        http_response=HttpResponse().with_status_code(200).with_body('{"token":"abc123"}'),
        scenario_name='LoginFlow',
        scenario_state='Started',
        new_scenario_state='LoggedIn',
        times=Times(remaining_times=1, unlimited=False),
    ),
    Expectation(
        http_request=HttpRequest(method='GET', path='/profile'),
        http_response=HttpResponse().with_status_code(200).with_body('{"name":"Alice"}'),
        scenario_name='LoginFlow',
        scenario_state='LoggedIn',
    ),
    Expectation(
        http_request=HttpRequest(method='GET', path='/profile'),
        http_response=HttpResponse().with_status_code(401).with_body('{"error":"Not authenticated"}'),
        scenario_name='LoginFlow',
        scenario_state='Started',
    ),
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = Client.new('localhost', 1080)

client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'POST', path: '/login'),
    http_response: HttpResponse.new(status_code: 200, body: '{"token":"abc123"}'),
    times: Times.exactly(1),
    scenario_name: 'LoginFlow',
    scenario_state: 'Started',
    new_scenario_state: 'LoggedIn'
  ),
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/profile'),
    http_response: HttpResponse.new(status_code: 200, body: '{"name":"Alice"}'),
    scenario_name: 'LoginFlow',
    scenario_state: 'LoggedIn'
  ),
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/profile'),
    http_response: HttpResponse.new(status_code: 401, body: '{"error":"Not authenticated"}'),
    scenario_name: 'LoginFlow',
    scenario_state: 'Started'
  )
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)

login := mockserver.Response().StatusCode(200).JSONBody(`{"token":"abc123"}`).Build()
profileOK := mockserver.Response().StatusCode(200).JSONBody(`{"name":"Alice"}`).Build()
profile401 := mockserver.Response().StatusCode(401).JSONBody(`{"error":"Not authenticated"}`).Build()
loginReq := mockserver.Request().Method("POST").Path("/login").Build()
profileReq := mockserver.Request().Method("GET").Path("/profile").Build()

client.Upsert(
    mockserver.Expectation{
        HttpRequest: &loginReq, HttpResponse: &login,
        ScenarioName: "LoginFlow", ScenarioState: "Started", NewScenarioState: "LoggedIn",
        Times: mockserver.Once(),
    },
    mockserver.Expectation{
        HttpRequest: &profileReq, HttpResponse: &profileOK,
        ScenarioName: "LoginFlow", ScenarioState: "LoggedIn",
    },
    mockserver.Expectation{
        HttpRequest: &profileReq, HttpResponse: &profile401,
        ScenarioName: "LoginFlow", ScenarioState: "Started",
    },
)
```

**.NET**

```csharp
using MockServer.Client;
using MockServer.Client.Models;

var client = new MockServerClient("localhost", 1080);

client.When(HttpRequest.Request().WithMethod("POST").WithPath("/login"), Times.Once())
    .WithScenarioName("LoginFlow")
    .WithScenarioState("Started")
    .WithNewScenarioState("LoggedIn")
    .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"token\":\"abc123\"}"));

client.When(HttpRequest.Request().WithMethod("GET").WithPath("/profile"))
    .WithScenarioName("LoginFlow")
    .WithScenarioState("LoggedIn")
    .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"name\":\"Alice\"}"));

client.When(HttpRequest.Request().WithMethod("GET").WithPath("/profile"))
    .WithScenarioName("LoginFlow")
    .WithScenarioState("Started")
    .Respond(HttpResponse.Response().WithStatusCode(401).WithBody("{\"error\":\"Not authenticated\"}"));
```

**Rust**

```rust
use mockserver_client::{ClientBuilder, Expectation, HttpRequest, HttpResponse, Times};

let client = ClientBuilder::new("localhost".to_string(), 1080).build().unwrap();

let expectations = vec![
    Expectation::new(HttpRequest::new().method("POST").path("/login"))
        .scenario_name("LoginFlow")
        .scenario_state("Started")
        .new_scenario_state("LoggedIn")
        .times(Times::once())
        .respond(HttpResponse::new().status_code(200).body(r#"{"token":"abc123"}"#)),
    Expectation::new(HttpRequest::new().method("GET").path("/profile"))
        .scenario_name("LoginFlow")
        .scenario_state("LoggedIn")
        .respond(HttpResponse::new().status_code(200).body(r#"{"name":"Alice"}"#)),
    Expectation::new(HttpRequest::new().method("GET").path("/profile"))
        .scenario_name("LoginFlow")
        .scenario_state("Started")
        .respond(HttpResponse::new().status_code(401).body(r#"{"error":"Not authenticated"}"#)),
];
client.upsert(&expectations).unwrap();
```

**PHP**

```php
use MockServer\Expectation;
use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\MockServerClient;
use MockServer\Times;

$client = new MockServerClient('localhost', 1080);

$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('POST')->path('/login'))
        ->scenarioName('LoginFlow')
        ->scenarioState('Started')
        ->newScenarioState('LoggedIn')
        ->times(Times::once())
        ->httpResponse(HttpResponse::response()->statusCode(200)->body('{"token":"abc123"}'))
);
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/profile'))
        ->scenarioName('LoginFlow')
        ->scenarioState('LoggedIn')
        ->httpResponse(HttpResponse::response()->statusCode(200)->body('{"name":"Alice"}'))
);
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/profile'))
        ->scenarioName('LoginFlow')
        ->scenarioState('Started')
        ->httpResponse(HttpResponse::response()->statusCode(401)->body('{"error":"Not authenticated"}'))
);
```

**REST API**

```bash
# Step 1: login returns a token once, advancing Started -> LoggedIn
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/login" },
  "httpResponse": { "statusCode": 200, "body": "{\"token\": \"abc123\"}" },
  "scenarioName": "LoginFlow",
  "scenarioState": "Started",
  "newScenarioState": "LoggedIn",
  "times": { "remainingTimes": 1 }
}'

# Step 2: once LoggedIn, GET /profile returns the user
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/profile" },
  "httpResponse": { "statusCode": 200, "body": "{\"name\": \"Alice\"}" },
  "scenarioName": "LoginFlow",
  "scenarioState": "LoggedIn"
}'

# Step 3: before login (Started), GET /profile is unauthorised
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/profile" },
  "httpResponse": { "statusCode": 401, "body": "{\"error\": \"Not authenticated\"}" },
  "scenarioName": "LoginFlow",
  "scenarioState": "Started"
}'
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

## Capturing & reusing request values

To **persist a value from one request and reuse it in a later response** — for example an order id sent in the first of
three calls that must appear in the response body of the third call — add a `capture` rule to the first expectation,
then read the value back with `scenario.get(...)` in a response template ([Response templates](response-templates.md))
on the later expectation. The captured value is held in scenario state, so it survives across the separate requests.

A `capture` rule extracts a value from the matched request and stores it under a name you choose. The `source` can be
`jsonPath`, `xpath`, `header`, `queryStringParameter`, `pathParameter` or `cookie`. The captured value can be read back
from **any of the three response-template engines**:

- **Velocity** — `$!scenario.get('orderId')`
- **JavaScript** — `scenario.get('orderId')`
- **Mustache** — `{{#scenario.get}}orderId{{/scenario.get}}` (a *section*, with the state name as the section body —
  Mustache cannot pass a method argument inline the way Velocity and JavaScript can)

> [!WARNING]
> **Not in this server.** A JavaScript template needs a JavaScript engine, which this server never ships (nor does
> MockServer's own image): an expectation with one is accepted, and the request it matches is answered `500`. Read
> captured values with Velocity or Mustache.

MockServer added `capture` rules in 8.0.0, and reading scenario state from Mustache later; on those older releases a
Velocity template on the first request writes the value with `scenario.set('name', ...)` and one on the later request
reads it back with `scenario.get('name')`.

### Three-Step order flow — capture the order id in step 1, then return it in the response body of step 3

The first expectation captures `$.id` from the request body into the scenario state key `orderId`. The second
expectation reads it back in a **response template**, so the id sent in step 1 appears in the response body of step 3.
Each client tab below registers both expectations in one go. The clients' step-3 template uses the JavaScript engine,
which this server does not run: swap its `templateType` and `template` fields for the **Velocity** or **Mustache**
read-back shown in the list above, as the REST API tab does with Velocity.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.HttpTemplate.template;
import org.mockserver.model.HttpTemplate;
import org.mockserver.model.CaptureRule;

// Step 1: capture the order id from the request body into scenario state "orderId"
mockServerClient
    .when(request().withMethod("POST").withPath("/order/step1"))
    .withCapture(CaptureRule.capture(CaptureRule.Source.jsonPath, "$.id", "orderId"))
    .respond(response().withStatusCode(200).withBody("{\"step\": 1}"));

// Step 3: read the captured id back in a JavaScript response template
mockServerClient
    .when(request().withMethod("POST").withPath("/order/step3"))
    .respond(template(HttpTemplate.TemplateType.JAVASCRIPT,
        "return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };"));
```

**JavaScript**

```javascript
var mockServerClient = require('mockserver-client').mockServerClient;
var client = mockServerClient('localhost', 1080);

await client.mockAnyResponse([
    {
        httpRequest: { method: 'POST', path: '/order/step1' },
        httpResponse: { statusCode: 200, body: JSON.stringify({ step: 1 }) },
        capture: [
            { source: 'jsonPath', expression: '$.id', into: 'orderId' }
        ]
    },
    {
        httpRequest: { method: 'POST', path: '/order/step3' },
        httpResponseTemplate: {
            templateType: 'JAVASCRIPT',
            template: "return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };"
        }
    }
]);
```

**Python**

```python
from mockserver import (
    CaptureRule, CaptureSource, Expectation, HttpRequest,
    HttpResponse, HttpTemplate, MockServerClient,
)

client = MockServerClient('localhost', 1080)

client.upsert(
    Expectation(
        http_request=HttpRequest(method='POST', path='/order/step1'),
        http_response=HttpResponse().with_status_code(200).with_body('{"step":1}'),
        capture=[CaptureRule(source=CaptureSource.JSON_PATH, expression='$.id', into='orderId')],
    ),
    Expectation(
        http_request=HttpRequest(method='POST', path='/order/step3'),
        http_response_template=HttpTemplate(
            template_type='JAVASCRIPT',
            template="return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };",
        ),
    ),
)
```

**Ruby**

```ruby
require 'mockserver-client'
include MockServer

client = Client.new('localhost', 1080)

client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'POST', path: '/order/step1'),
    http_response: HttpResponse.new(status_code: 200, body: '{"step":1}'),
    capture: [CaptureRule.new(source: 'jsonPath', expression: '$.id', into: 'orderId')]
  ),
  Expectation.new(
    http_request: HttpRequest.new(method: 'POST', path: '/order/step3'),
    http_response_template: HttpTemplate.new(
      template_type: 'JAVASCRIPT',
      template: "return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };"
    )
  )
)
```

**Go**

```go
import mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"

client := mockserver.New("localhost", 1080)

step1Req := mockserver.Request().Method("POST").Path("/order/step1").Build()
step1Resp := mockserver.Response().StatusCode(200).JSONBody(`{"step":1}`).Build()
step1Capture := mockserver.NewCaptureRule(mockserver.CaptureSourceJSONPath, "$.id", "orderId")

step3Req := mockserver.Request().Method("POST").Path("/order/step3").Build()
step3Tmpl := mockserver.ResponseTemplate("JAVASCRIPT").
    Template(`return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };`).
    Build()

client.Upsert(
    mockserver.Expectation{
        HttpRequest:  &step1Req,
        HttpResponse: &step1Resp,
        Capture:      []mockserver.CaptureRule{step1Capture},
    },
    mockserver.Expectation{
        HttpRequest:          &step3Req,
        HttpResponseTemplate: &step3Tmpl,
    },
)
```

**.NET**

```csharp
using System.Collections.Generic;
using MockServer.Client;
using MockServer.Client.Models;

var client = new MockServerClient("localhost", 1080);

// Step 1 — capture rule (model-object form; capture has no fluent setter)
client.Upsert(new Expectation
{
    HttpRequest = HttpRequest.Request().WithMethod("POST").WithPath("/order/step1"),
    HttpResponse = HttpResponse.Response().WithStatusCode(200).WithBody("{\"step\":1}"),
    Capture = new List<CaptureRule> { CaptureRule.Of("jsonPath", "$.id", "orderId") },
});

// Step 3 — JavaScript response template (fluent form)
client.When(HttpRequest.Request().WithMethod("POST").WithPath("/order/step3"))
    .RespondWithTemplate(HttpTemplate.OfType(TemplateType.JAVASCRIPT)
        .WithTemplate("return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };"));
```

**Rust**

```rust
use mockserver_client::{
    CaptureRule, ClientBuilder, Expectation, HttpRequest, HttpResponse, HttpTemplate,
};

let client = ClientBuilder::new("localhost".to_string(), 1080).build().unwrap();

let expectations = vec![
    Expectation::new(HttpRequest::new().method("POST").path("/order/step1"))
        .capture_rule(CaptureRule::new("jsonPath", "$.id", "orderId"))
        .respond(HttpResponse::new().status_code(200).body(r#"{"step":1}"#)),
    Expectation::new(HttpRequest::new().method("POST").path("/order/step3"))
        .respond_template(HttpTemplate::new(
            "JAVASCRIPT",
            r#"return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };"#,
        )),
];
client.upsert(&expectations).unwrap();
```

**PHP**

The PHP client has no typed `capture` or response-template model, so it submits the same expectations as raw JSON via
`Expectation::fromArray(...)`.

```php
$client->upsertExpectation(Expectation::fromArray([
    'httpRequest'  => ['method' => 'POST', 'path' => '/order/step1'],
    'httpResponse' => ['statusCode' => 200, 'body' => '{"step":1}'],
    'capture'      => [
        ['source' => 'jsonPath', 'expression' => '$.id', 'into' => 'orderId'],
    ],
]));
$client->upsertExpectation(Expectation::fromArray([
    'httpRequest'          => ['method' => 'POST', 'path' => '/order/step3'],
    'httpResponseTemplate' => [
        'templateType' => 'JAVASCRIPT',
        'template'     => "return { statusCode: 200, body: JSON.stringify({ orderId: scenario.get('orderId'), status: 'complete' }) };",
    ],
]));
```

**REST API**

```bash
# Step 1: capture the order id from the request body into scenario state "orderId"
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/order/step1" },
  "capture": [
    { "source": "jsonPath", "expression": "$.id", "into": "orderId" }
  ],
  "httpResponse": { "statusCode": 200, "body": "{\"step\": 1}" }
}'

# Step 3: read the captured id back in a Velocity response template
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "POST", "path": "/order/step3" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "{ \"statusCode\": 200, \"body\": { \"orderId\": \"$!scenario.get('\''orderId'\'')\", \"status\": \"complete\" } }"
  }
}'

# Send step 1 with an id - the capture fires when this request is served
curl -X POST http://localhost:1080/order/step1 -d '{"id": "ORDER-123"}'

# Send step 3 - the response body now contains the id captured in step 1
curl -X POST http://localhost:1080/order/step3
# => {"orderId": "ORDER-123", "status": "complete"}
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

## Sequential / cycling responses

A single expectation can return **multiple different responses** by providing an array in `httpResponses` instead of a
single `httpResponse`. This does not require a named scenario. The `responseMode` field controls how responses are
selected:

- **SEQUENTIAL** (default) — responses are returned in order, cycling back to the first after the last
- **RANDOM** — a random response is picked from the list for each request
- **WEIGHTED** — a response is selected probabilistically using relative weights in `responseWeights` (index-aligned
  with `httpResponses`)
- **SWITCH** — serve the first response for the first `switchAfter` requests, then switch permanently to the next
  response; stays on the last response once reached

### Sequential cycling — one expectation cycles 200, 503, 200, then wraps back

Use `httpResponses` (plural) with `responseMode: "SEQUENTIAL"`. The first request returns the first response, the second
returns the second, and so on. After the last response the cycle restarts. The fourth call below wraps back to the first
(200).

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import org.mockserver.mock.ResponseMode;
import java.util.Arrays;

mockServerClient
    .when(request().withMethod("GET").withPath("/api/status"))
    .withResponseMode(ResponseMode.SEQUENTIAL)
    .withHttpResponses(Arrays.asList(
        response().withStatusCode(200).withBody(json("{\"status\":\"ok\"}")),
        response().withStatusCode(503).withBody(json("{\"status\":\"degraded\"}")),
        response().withStatusCode(200).withBody(json("{\"status\":\"ok\"}"))
    ));
```

**JavaScript**

```javascript
await client.mockAnyResponse({
    httpRequest: { method: 'GET', path: '/api/status' },
    httpResponses: [
        { statusCode: 200, body: JSON.stringify({ status: 'ok' }) },
        { statusCode: 503, body: JSON.stringify({ status: 'degraded' }) },
        { statusCode: 200, body: JSON.stringify({ status: 'ok' }) }
    ],
    responseMode: 'SEQUENTIAL'
});
```

**Python**

```python
from mockserver import Expectation, HttpRequest, HttpResponse, MockServerClient, ResponseMode

client.upsert(
    Expectation(
        http_request=HttpRequest(method='GET', path='/api/status'),
        http_responses=[
            HttpResponse().with_status_code(200).with_body('{"status":"ok"}'),
            HttpResponse().with_status_code(503).with_body('{"status":"degraded"}'),
            HttpResponse().with_status_code(200).with_body('{"status":"ok"}'),
        ],
        response_mode=ResponseMode.SEQUENTIAL,
    )
)
```

**Ruby**

```ruby
client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/api/status'),
    http_responses: [
      HttpResponse.new(status_code: 200, body: '{"status":"ok"}'),
      HttpResponse.new(status_code: 503, body: '{"status":"degraded"}'),
      HttpResponse.new(status_code: 200, body: '{"status":"ok"}')
    ],
    response_mode: ResponseMode::SEQUENTIAL
  )
)
```

**Go**

```go
client.
    When(mockserver.Request().Method("GET").Path("/api/status")).
    WithResponseMode(mockserver.ResponseModeSequential).
    RespondMultiple(
        mockserver.Response().StatusCode(200).JSONBody(`{"status":"ok"}`),
        mockserver.Response().StatusCode(503).JSONBody(`{"status":"degraded"}`),
        mockserver.Response().StatusCode(200).JSONBody(`{"status":"ok"}`),
    )
```

**.NET**

```csharp
client.When(HttpRequest.Request().WithMethod("GET").WithPath("/api/status"))
    .WithResponseMode(ResponseMode.SEQUENTIAL)
    .Respond(new[]
    {
        HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\":\"ok\"}").Build(),
        HttpResponse.Response().WithStatusCode(503).WithBody("{\"status\":\"degraded\"}").Build(),
        HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\":\"ok\"}").Build()
    });
```

**Rust**

```rust
let expectation = Expectation::new(HttpRequest::new().method("GET").path("/api/status"))
    .http_responses(vec![
        HttpResponse::new().status_code(200).body(r#"{"status":"ok"}"#),
        HttpResponse::new().status_code(503).body(r#"{"status":"degraded"}"#),
        HttpResponse::new().status_code(200).body(r#"{"status":"ok"}"#),
    ])
    .response_mode(ResponseMode::Sequential);
client.upsert(&[expectation]).unwrap();
```

**PHP**

```php
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/api/status'))
        ->responseMode(ResponseMode::SEQUENTIAL)
        ->httpResponses(
            HttpResponse::response()->statusCode(200)->body('{"status":"ok"}'),
            HttpResponse::response()->statusCode(503)->body('{"status":"degraded"}'),
            HttpResponse::response()->statusCode(200)->body('{"status":"ok"}'),
        )
);
```

**REST API**

```bash
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/api/status" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"status\": \"ok\"}" },
    { "statusCode": 503, "body": "{\"status\": \"degraded\"}" },
    { "statusCode": 200, "body": "{\"status\": \"ok\"}" }
  ],
  "responseMode": "SEQUENTIAL"
}'
# GET /api/status 4 times -> 200, 503, 200, 200 (4th cycles back to first)
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

### SWITCH after N calls — succeed for the first N requests, then permanently fail

With `responseMode: "SWITCH"` and `switchAfter: 3`, the first three requests return the first response and every
subsequent request returns the second. Useful for modelling a service that works for a while and then degrades, without
needing a full named scenario.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import org.mockserver.mock.ResponseMode;
import java.util.Arrays;

mockServerClient
    .when(request().withMethod("GET").withPath("/api/orders"))
    .withResponseMode(ResponseMode.SWITCH)
    .withSwitchAfter(3)
    .withHttpResponses(Arrays.asList(
        response().withStatusCode(200).withBody(json("{\"status\":\"ok\"}")),
        response().withStatusCode(503).withBody(json("{\"status\":\"unavailable\"}"))
    ));
```

**JavaScript**

```javascript
await client.mockAnyResponse({
    httpRequest: { method: 'GET', path: '/api/orders' },
    httpResponses: [
        { statusCode: 200, body: JSON.stringify({ status: 'ok' }) },
        { statusCode: 503, body: JSON.stringify({ status: 'unavailable' }) }
    ],
    responseMode: 'SWITCH',
    switchAfter: 3
});
```

**Python**

```python
from mockserver import Expectation, HttpRequest, HttpResponse, ResponseMode

client.upsert(
    Expectation(
        http_request=HttpRequest(method='GET', path='/api/orders'),
        http_responses=[
            HttpResponse().with_status_code(200).with_body('{"status":"ok"}'),
            HttpResponse().with_status_code(503).with_body('{"status":"unavailable"}'),
        ],
        response_mode=ResponseMode.SWITCH,
        switch_after=3,
    )
)
```

**Ruby**

```ruby
client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/api/orders'),
    http_responses: [
      HttpResponse.new(status_code: 200, body: '{"status":"ok"}'),
      HttpResponse.new(status_code: 503, body: '{"status":"unavailable"}')
    ],
    response_mode: ResponseMode::SWITCH,
    switch_after: 3
  )
)
```

**Go**

```go
client.
    When(mockserver.Request().Method("GET").Path("/api/orders")).
    WithResponseMode(mockserver.ResponseModeSwitch).
    WithSwitchAfter(3).
    RespondMultiple(
        mockserver.Response().StatusCode(200).JSONBody(`{"status":"ok"}`),
        mockserver.Response().StatusCode(503).JSONBody(`{"status":"unavailable"}`),
    )
```

**.NET**

```csharp
client.When(HttpRequest.Request().WithMethod("GET").WithPath("/api/orders"))
    .WithResponseMode(ResponseMode.SWITCH)
    .WithSwitchAfter(3)
    .Respond(new[]
    {
        HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\":\"ok\"}").Build(),
        HttpResponse.Response().WithStatusCode(503).WithBody("{\"status\":\"unavailable\"}").Build()
    });
```

**Rust**

```rust
let expectation = Expectation::new(HttpRequest::new().method("GET").path("/api/orders"))
    .http_responses(vec![
        HttpResponse::new().status_code(200).body(r#"{"status":"ok"}"#),
        HttpResponse::new().status_code(503).body(r#"{"status":"unavailable"}"#),
    ])
    .response_mode(ResponseMode::Switch)
    .switch_after(3);
client.upsert(&[expectation]).unwrap();
```

**PHP**

```php
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/api/orders'))
        ->responseMode(ResponseMode::SWITCH)
        ->switchAfter(3)
        ->httpResponses(
            HttpResponse::response()->statusCode(200)->body('{"status":"ok"}'),
            HttpResponse::response()->statusCode(503)->body('{"status":"unavailable"}'),
        )
);
```

**REST API**

```bash
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/api/orders" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"status\": \"ok\"}" },
    { "statusCode": 503, "body": "{\"status\": \"unavailable\"}" }
  ],
  "responseMode": "SWITCH",
  "switchAfter": 3
}'
# Calls 1-3: 200; call 4 onwards: 503
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

### WEIGHTED responses — simulate an 80% success / 20% failure split

With `responseMode: "WEIGHTED"`, each response is selected probabilistically using the relative weights in
`responseWeights` (index-aligned with `httpResponses`). Weights do not need to sum to 100 — they are normalised
internally. A weight of `[4, 1]` and `[80, 20]` both produce an 80% / 20% split.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;
import org.mockserver.mock.ResponseMode;
import java.util.Arrays;

mockServerClient
    .when(request().withMethod("GET").withPath("/api/payments"))
    .withResponseMode(ResponseMode.WEIGHTED)
    .withResponseWeights(Arrays.asList(80, 20))
    .withHttpResponses(Arrays.asList(
        response().withStatusCode(200).withBody(json("{\"status\":\"ok\"}")),
        response().withStatusCode(503).withBody(json("{\"status\":\"unavailable\"}"))
    ));
```

**JavaScript**

```javascript
await client.mockAnyResponse({
    httpRequest: { method: 'GET', path: '/api/payments' },
    httpResponses: [
        { statusCode: 200, body: JSON.stringify({ status: 'ok' }) },
        { statusCode: 503, body: JSON.stringify({ status: 'unavailable' }) }
    ],
    responseMode: 'WEIGHTED',
    responseWeights: [80, 20]
});
```

**Python**

```python
from mockserver import Expectation, HttpRequest, HttpResponse, ResponseMode

client.upsert(
    Expectation(
        http_request=HttpRequest(method='GET', path='/api/payments'),
        http_responses=[
            HttpResponse().with_status_code(200).with_body('{"status":"ok"}'),
            HttpResponse().with_status_code(503).with_body('{"status":"unavailable"}'),
        ],
        response_mode=ResponseMode.WEIGHTED,
        response_weights=[80, 20],
    )
)
```

**Ruby**

```ruby
client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/api/payments'),
    http_responses: [
      HttpResponse.new(status_code: 200, body: '{"status":"ok"}'),
      HttpResponse.new(status_code: 503, body: '{"status":"unavailable"}')
    ],
    response_mode: ResponseMode::WEIGHTED,
    response_weights: [80, 20]
  )
)
```

**Go**

```go
client.
    When(mockserver.Request().Method("GET").Path("/api/payments")).
    WithResponseMode(mockserver.ResponseModeWeighted).
    WithResponseWeights(80, 20).
    RespondMultiple(
        mockserver.Response().StatusCode(200).JSONBody(`{"status":"ok"}`),
        mockserver.Response().StatusCode(503).JSONBody(`{"status":"unavailable"}`),
    )
```

**.NET**

```csharp
client.When(HttpRequest.Request().WithMethod("GET").WithPath("/api/payments"))
    .WithResponseMode(ResponseMode.WEIGHTED)
    .WithResponseWeights(new[] { 80, 20 })
    .Respond(new[]
    {
        HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\":\"ok\"}").Build(),
        HttpResponse.Response().WithStatusCode(503).WithBody("{\"status\":\"unavailable\"}").Build()
    });
```

**Rust**

```rust
let expectation = Expectation::new(HttpRequest::new().method("GET").path("/api/payments"))
    .http_responses(vec![
        HttpResponse::new().status_code(200).body(r#"{"status":"ok"}"#),
        HttpResponse::new().status_code(503).body(r#"{"status":"unavailable"}"#),
    ])
    .response_mode(ResponseMode::Weighted)
    .response_weights(vec![80, 20]);
client.upsert(&[expectation]).unwrap();
```

**PHP**

```php
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/api/payments'))
        ->responseMode(ResponseMode::WEIGHTED)
        ->responseWeights(80, 20)
        ->httpResponses(
            HttpResponse::response()->statusCode(200)->body('{"status":"ok"}'),
            HttpResponse::response()->statusCode(503)->body('{"status":"unavailable"}'),
        )
);
```

**REST API**

```bash
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/api/payments" },
  "httpResponses": [
    { "statusCode": 200, "body": "{\"status\": \"ok\"}" },
    { "statusCode": 503, "body": "{\"status\": \"unavailable\"}" }
  ],
  "responseMode": "WEIGHTED",
  "responseWeights": [80, 20]
}'
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

**Force a specific variant per request.** A caller can pick exactly which entry of an `httpResponses` list it receives
by sending the `x-mockserver-response-index` request header with a 0-based index — overriding `responseMode` for that
one request only. This is handy for asserting a single variant (for example the `503` failure case) on demand without
exhausting or reordering the sequence. The forced request is a *peek*: it does not advance the sequential/switch
rotation seen by other requests. An out-of-range or non-numeric value is simply ignored (normal selection applies), and
single-response expectations ignore the header.

### Force a variant — ask for the second (503) response of a sequence on demand

Given the `SEQUENTIAL` expectation above (200 then 503), send `x-mockserver-response-index: 1` to force the second
response for this request, regardless of where the rotation currently sits.

```bash status=503
curl -H 'x-mockserver-response-index: 1' http://localhost:1080/api/payments
# -> 503 { "status": "unavailable" }  (the sequence position is unchanged for the next caller)
```

## Timed & triggered scenario flows

Beyond expectation-driven state transitions, the server supports **timed auto-transitions** and **external triggers**
via REST endpoints and typed client helpers. These let you model scenarios where state changes happen after a time delay
(for example, a background job completing) or are driven by a test harness rather than by an incoming request.

### Timed auto-transition — model a deployment that automatically completes after 1 second

Register expectations for each state, then call `PUT /mockserver/scenario/{name}` with `state`, `transitionAfterMs`, and
`nextState`. The scenario enters the state immediately and automatically advances after the delay. The transition only
fires if the scenario is still in the expected state when the timer expires — any intervening manual trigger or
expectation match cancels it.

<!-- tabs -->

**Java**

```java
// Register expectations for each state first ...

// Then schedule the timed transition:
mockServerClient.scenario("DeployFlow").set("Deploying", 1000L, "Deployed");

// GET /status returns "deploying" immediately, "complete" after ~1s
Thread.sleep(1300L);
// now "complete"
```

**JavaScript**

```javascript
// Register expectations for each state first ...

// Set the starting state with a timed auto-transition:
await client.scenario('DeployFlow').set('Deploying', { transitionAfterMs: 1000, nextState: 'Deployed' });

await new Promise(resolve => setTimeout(resolve, 1300));
// GET /status now returns "complete"
```

**Python**

```python
import time

# Register expectations for each state first ...

client.scenario('DeployFlow').set(
    'Deploying', transition_after_ms=1000, next_state='Deployed'
)

time.sleep(1.3)
# GET /status now returns "complete"
```

**Ruby**

```ruby
# Register expectations for each state first ...

client.scenario('DeployFlow').set('Deploying', transition_after_ms: 1000, next_state: 'Deployed')

sleep(1.3)
# GET /status now returns "complete"
```

**Go**

```go
import "time"

// Register expectations for each state first ...

client.Scenario("DeployFlow").SetTimed("Deploying", 1000, "Deployed")

time.Sleep(1300 * time.Millisecond)
// GET /status now returns "complete"
```

**.NET**

```csharp
// Register expectations for each state first ...

client.Scenario("DeployFlow").Set("Deploying", 1000, "Deployed");

await Task.Delay(1300);
// GET /status now returns "complete"
```

**Rust**

```rust
use std::time::Duration;

// Register expectations for each state first ...

client.scenario("DeployFlow").set_timed("Deploying", 1000, "Deployed").unwrap();

std::thread::sleep(Duration::from_millis(1300));
// GET /status now returns "complete"
```

**PHP**

```php
// Register expectations for each state first ...

$client->scenario('DeployFlow')->set('Deploying', 1000, 'Deployed');

usleep(1_300_000);
// GET /status now returns "complete"
```

**REST API**

```bash
# Register the two expectations (one per state):
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/status" },
  "httpResponse": { "statusCode": 200, "body": "deploying" },
  "scenarioName": "DeployFlow",
  "scenarioState": "Deploying"
}'
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/status" },
  "httpResponse": { "statusCode": 200, "body": "complete" },
  "scenarioName": "DeployFlow",
  "scenarioState": "Deployed"
}'

# Enter "Deploying" now, auto-advance to "Deployed" after 1000ms:
curl -X PUT http://localhost:1080/mockserver/scenario/DeployFlow \
  -H "Content-Type: application/json" \
  -d '{ "state": "Deploying", "transitionAfterMs": 1000, "nextState": "Deployed" }'

# GET /status returns "deploying" now, "complete" after ~1s
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

### External trigger — flip a dependency from healthy to down on demand from your test harness

Call `PUT /mockserver/scenario/{name}/trigger` with `{"newState": "..."}` to jump the scenario to any state immediately.
This is ideal for simulating failure injection, CI pipeline gates, or test teardown without waiting for a timer.

<!-- tabs -->

**Java**

```java
// Register expectations first ...

mockServerClient.scenario("HealthFlow").trigger("Down");
```

**JavaScript**

```javascript
// Register expectations first ...

await client.scenario('HealthFlow').trigger('Down');
```

**Python**

```python
# Register expectations first ...

client.scenario('HealthFlow').trigger('Down')
```

**Ruby**

```ruby
# Register expectations first ...

client.scenario('HealthFlow').trigger('Down')
```

**Go**

```go
// Register expectations first ...

client.Scenario("HealthFlow").Trigger("Down")
```

**.NET**

```csharp
// Register expectations first ...

client.Scenario("HealthFlow").Trigger("Down");
```

**Rust**

```rust
// Register expectations first ...

client.scenario("HealthFlow").trigger("Down").unwrap();
```

**PHP**

```php
// Register expectations first ...

$client->scenario('HealthFlow')->trigger('Down');
```

**REST API**

```bash
# Register expectations first:
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/health" },
  "httpResponse": { "statusCode": 200, "body": "healthy" },
  "scenarioName": "HealthFlow",
  "scenarioState": "Started"
}'
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/health" },
  "httpResponse": { "statusCode": 503, "body": "down" },
  "scenarioName": "HealthFlow",
  "scenarioState": "Down"
}'

# GET /health -> 200 healthy (default Started state)

# Trigger the failure from the test harness:
curl -X PUT http://localhost:1080/mockserver/scenario/HealthFlow/trigger \
  -H "Content-Type: application/json" \
  -d '{ "newState": "Down" }'

# GET /health -> 503 down
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

## Cross-Protocol scenario correlation

Scenario state transitions are not limited to HTTP request matches. A **DNS query, WebSocket connection, gRPC request,
or HTTP request** can advance a named scenario via a `crossProtocolScenarios` array on an expectation. This lets you
model multi-protocol test flows where, for example, a WebSocket connection must be established before certain HTTP
endpoints become active.

Each entry in `crossProtocolScenarios` specifies:

- **trigger** — the event type: `HTTP_REQUEST`, `WEBSOCKET_CONNECT`, `DNS_QUERY`, or `GRPC_REQUEST`
- **matchPattern** — optional substring filter on the event identifier (HTTP path, WebSocket URL, DNS query name, or
  gRPC service name); omit to match all events of that type
- **scenarioName** — the scenario to advance
- **targetState** — the state to transition to

Multiple entries are evaluated independently — a single event can advance several scenarios at once.

In Java, `withCrossProtocolScenario(CrossProtocolScenario)` (singular, used below) appends one entry;
`withCrossProtocolScenarios(List<CrossProtocolScenario>)` (plural) replaces the whole `crossProtocolScenarios` list in
one call.

### Cross-Protocol trigger — a request to /events unlocks GET /api/conn-status by advancing a shared scenario

The first expectation handles GET /events and carries a `crossProtocolScenarios` entry with `trigger: "HTTP_REQUEST"`
that advances `ConnFlow` to `Connected`. The second expectation gates on that state, so it only matches after /events
has been called. The same mechanism works with `WEBSOCKET_CONNECT`, `DNS_QUERY`, and `GRPC_REQUEST` triggers.

<!-- tabs -->

**Java**

```java
import org.mockserver.model.CrossProtocolScenario;

mockServerClient
    .when(request().withMethod("GET").withPath("/events"))
    .withCrossProtocolScenario(
        CrossProtocolScenario.onHttpPath("/events", "ConnFlow", "Connected"))
    .respond(response().withStatusCode(200));

mockServerClient
    .when(request().withMethod("GET").withPath("/api/conn-status"))
    .withScenarioName("ConnFlow")
    .withScenarioState("Connected")
    .respond(response().withStatusCode(200).withBody(json("{\"status\":\"connected\"}")));
```

**JavaScript**

```javascript
await client.mockAnyResponse([
    {
        httpRequest: { method: 'GET', path: '/events' },
        httpResponse: { statusCode: 200 },
        crossProtocolScenarios: [{
            trigger: 'HTTP_REQUEST',
            matchPattern: '/events',
            scenarioName: 'ConnFlow',
            targetState: 'Connected'
        }]
    },
    {
        httpRequest: { method: 'GET', path: '/api/conn-status' },
        httpResponse: { statusCode: 200, body: JSON.stringify({ status: 'connected' }) },
        scenarioName: 'ConnFlow',
        scenarioState: 'Connected'
    }
]);
```

**Python**

```python
from mockserver import CrossProtocolScenario, Expectation, HttpRequest, HttpResponse, MockServerClient

client.upsert(
    Expectation(
        http_request=HttpRequest(method='GET', path='/events'),
        http_response=HttpResponse().with_status_code(200),
        cross_protocol_scenarios=[
            CrossProtocolScenario(
                trigger='HTTP_REQUEST',
                match_pattern='/events',
                scenario_name='ConnFlow',
                target_state='Connected',
            )
        ],
    ),
    Expectation(
        http_request=HttpRequest(method='GET', path='/api/conn-status'),
        http_response=HttpResponse().with_status_code(200).with_body('{"status":"connected"}'),
        scenario_name='ConnFlow',
        scenario_state='Connected',
    ),
)
```

**Ruby**

```ruby
client.upsert(
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/events'),
    http_response: HttpResponse.new(status_code: 200),
    cross_protocol_scenarios: [
      CrossProtocolScenario.new(
        trigger: CrossProtocolTrigger::HTTP_REQUEST,
        match_pattern: '/events',
        scenario_name: 'ConnFlow',
        target_state: 'Connected'
      )
    ]
  ),
  Expectation.new(
    http_request: HttpRequest.new(method: 'GET', path: '/api/conn-status'),
    http_response: HttpResponse.new(status_code: 200, body: '{"status":"connected"}'),
    scenario_name: 'ConnFlow',
    scenario_state: 'Connected'
  )
)
```

**Go**

```go
client.
    When(mockserver.Request().Method("GET").Path("/events")).
    WithCrossProtocolScenario(mockserver.CrossProtocolScenario{
        Trigger:      mockserver.CrossProtocolTriggerHTTPRequest,
        MatchPattern: "/events",
        ScenarioName: "ConnFlow",
        TargetState:  "Connected",
    }).
    Respond(mockserver.Response().StatusCode(200))

connStatusReq := mockserver.Request().Method("GET").Path("/api/conn-status").Build()
connected := mockserver.Response().StatusCode(200).JSONBody(`{"status":"connected"}`).Build()
client.Upsert(mockserver.Expectation{
    HttpRequest:   &connStatusReq,
    HttpResponse:  &connected,
    ScenarioName:  "ConnFlow",
    ScenarioState: "Connected",
})
```

**.NET**

```csharp
client.When(HttpRequest.Request().WithMethod("GET").WithPath("/events"))
    .WithCrossProtocolScenario(new CrossProtocolScenario
    {
        Trigger = CrossProtocolTrigger.HTTP_REQUEST,
        MatchPattern = "/events",
        ScenarioName = "ConnFlow",
        TargetState = "Connected"
    })
    .Respond(HttpResponse.Response().WithStatusCode(200));

client.When(HttpRequest.Request().WithMethod("GET").WithPath("/api/conn-status"))
    .WithScenarioName("ConnFlow")
    .WithScenarioState("Connected")
    .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("{\"status\":\"connected\"}"));
```

**Rust**

```rust
use mockserver_client::{CrossProtocolScenario, CrossProtocolTrigger, Expectation, HttpRequest, HttpResponse};

let expectations = vec![
    Expectation::new(HttpRequest::new().method("GET").path("/events"))
        .cross_protocol_scenario(
            CrossProtocolScenario::new(CrossProtocolTrigger::HttpRequest, "ConnFlow", "Connected")
                .match_pattern("/events"),
        )
        .respond(HttpResponse::new().status_code(200)),
    Expectation::new(HttpRequest::new().method("GET").path("/api/conn-status"))
        .scenario_name("ConnFlow")
        .scenario_state("Connected")
        .respond(HttpResponse::new().status_code(200).body(r#"{"status":"connected"}"#)),
];
client.upsert(&expectations).unwrap();
```

**PHP**

```php
use MockServer\CrossProtocolScenario;
use MockServer\CrossProtocolTrigger;

$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/events'))
        ->httpResponse(HttpResponse::response()->statusCode(200))
        ->crossProtocolScenarios(
            CrossProtocolScenario::trigger(CrossProtocolTrigger::HTTP_REQUEST)
                ->matchPattern('/events')
                ->scenarioName('ConnFlow')
                ->targetState('Connected'),
        )
);
$client->upsertExpectation(
    (new Expectation())
        ->httpRequest(HttpRequest::request()->method('GET')->path('/api/conn-status'))
        ->scenarioName('ConnFlow')
        ->scenarioState('Connected')
        ->httpResponse(HttpResponse::response()->statusCode(200)->body('{"status":"connected"}'))
);
```

**REST API**

```bash
# Expectation 1: /events fires the cross-protocol trigger
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/events" },
  "httpResponse": { "statusCode": 200 },
  "crossProtocolScenarios": [
    {
      "trigger": "HTTP_REQUEST",
      "matchPattern": "/events",
      "scenarioName": "ConnFlow",
      "targetState": "Connected"
    }
  ]
}'

# Expectation 2: only active once ConnFlow is Connected
curl -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/api/conn-status" },
  "httpResponse": { "statusCode": 200, "body": "{\"status\":\"connected\"}" },
  "scenarioName": "ConnFlow",
  "scenarioState": "Connected"
}'

# Before /events: GET /api/conn-status -> 404 (unmatched)
# After  /events: GET /api/conn-status -> 200
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

## Scenario REST API & client helper

The following endpoints let you inspect and control scenario state directly, without going through expectation matching.
All typed clients expose these as a `scenario(name)` helper.

| Method | Endpoint | Body | What it does |
| --- | --- | --- | --- |
| `GET` | `/mockserver/scenario` | — | Return all known scenarios and their current state |
| `GET` | `/mockserver/scenario/{name}` | — | Return `{"scenarioName": "...", "currentState": "..."}` for the named scenario |
| `PUT` | `/mockserver/scenario/{name}` | `{"state": "...", "transitionAfterMs"?: N, "nextState"?: "..."}` | Set the scenario to `state` immediately; optionally schedule an auto-transition to `nextState` after `transitionAfterMs` milliseconds |
| `PUT` | `/mockserver/scenario/{name}/trigger` | `{"newState": "..."}` | Jump the scenario to `newState` immediately, cancelling any pending timed transition |

### REST API reference — inspect and control scenarios with curl

<!-- tabs -->

**Java**

```java
// Inspect state:
String state = mockServerClient.scenario("DeployFlow").state();

// Set state immediately:
mockServerClient.scenario("DeployFlow").set("Deploying");

// Set state with timed auto-transition (transitionAfterMs, nextState):
mockServerClient.scenario("DeployFlow").set("Deploying", 5000L, "Deployed");

// Jump to a state immediately:
mockServerClient.scenario("DeployFlow").trigger("Failed");

// List all scenarios:
List<ScenarioState> all = mockServerClient.scenarios();
```

**JavaScript**

```javascript
// Get state:
const state = await client.scenario('DeployFlow').state();

// Set state immediately:
await client.scenario('DeployFlow').set('Deploying');

// Set state with timed auto-transition:
await client.scenario('DeployFlow').set('Deploying', { transitionAfterMs: 5000, nextState: 'Deployed' });

// Jump immediately:
await client.scenario('DeployFlow').trigger('Failed');

// List all:
const all = await client.scenarios();
```

**Python**

```python
# Get state:
state = client.scenario('DeployFlow').state()

# Set state immediately:
client.scenario('DeployFlow').set('Deploying')

# Set state with timed auto-transition:
client.scenario('DeployFlow').set('Deploying', transition_after_ms=5000, next_state='Deployed')

# Jump immediately:
client.scenario('DeployFlow').trigger('Failed')

# List all:
all_scenarios = client.scenarios()
```

**Ruby**

```ruby
# List all:
all = client.scenarios

# Get state:
state = client.scenario('DeployFlow').state

# Set state immediately:
client.scenario('DeployFlow').set('Deploying')

# Set state with timed auto-transition:
client.scenario('DeployFlow').set('Deploying', transition_after_ms: 5000, next_state: 'Deployed')

# Jump immediately:
client.scenario('DeployFlow').trigger('Failed')
```

**Go**

```go
// Get state:
state, err := client.Scenario("DeployFlow").State()

// Set state immediately:
client.Scenario("DeployFlow").Set("Deploying")

// Set state with timed auto-transition:
client.Scenario("DeployFlow").SetTimed("Deploying", 5000, "Deployed")

// Jump immediately:
client.Scenario("DeployFlow").Trigger("Failed")

// List all:
all, err := client.Scenarios()
```

**.NET**

```csharp
// Get state:
var state = client.Scenario("DeployFlow").State();

// Set state immediately:
client.Scenario("DeployFlow").Set("Deploying");

// Set state with timed auto-transition:
client.Scenario("DeployFlow").Set("Deploying", 5000, "Deployed");

// Jump immediately:
client.Scenario("DeployFlow").Trigger("Failed");

// List all:
var all = client.Scenarios();
```

**Rust**

```rust
// Get state:
let state = client.scenario("DeployFlow").state().unwrap();

// Set state immediately:
client.scenario("DeployFlow").set("Deploying").unwrap();

// Set state with timed auto-transition:
client.scenario("DeployFlow").set_timed("Deploying", 5000, "Deployed").unwrap();

// Jump immediately:
client.scenario("DeployFlow").trigger("Failed").unwrap();

// List all:
let all = client.scenarios().unwrap();
```

**PHP**

```php
// Get state:
$state = $client->scenario('DeployFlow')->state();

// Set state immediately:
$client->scenario('DeployFlow')->set('Deploying');

// Set state with timed auto-transition:
$client->scenario('DeployFlow')->set('Deploying', 5000, 'Deployed');

// Jump immediately:
$client->scenario('DeployFlow')->trigger('Failed');

// List all:
$all = $client->scenarios();
```

**REST API**

```bash
# List all scenarios and their current state:
curl -X GET http://localhost:1080/mockserver/scenario

# Get the current state of a specific scenario:
curl -X GET http://localhost:1080/mockserver/scenario/DeployFlow
# -> {"scenarioName": "DeployFlow", "currentState": "Started"}

# Set state immediately (no timed transition):
curl -X PUT http://localhost:1080/mockserver/scenario/DeployFlow \
  -H "Content-Type: application/json" \
  -d '{"state": "Deploying"}'

# Set state with a timed auto-transition after 5 seconds:
curl -X PUT http://localhost:1080/mockserver/scenario/DeployFlow \
  -H "Content-Type: application/json" \
  -d '{"state": "Deploying", "transitionAfterMs": 5000, "nextState": "Deployed"}'

# Jump to a state immediately (cancels any pending timed transition):
curl -X PUT http://localhost:1080/mockserver/scenario/DeployFlow/trigger \
  -H "Content-Type: application/json" \
  -d '{"newState": "Failed"}'
```

<!-- /tabs -->

Runnable example:
[examples/curl/scenario](https://github.com/mock-server/mockserver-monorepo/tree/master/examples/curl/scenario) (and the
same under `examples/<language>/scenario`).

## Multi-Turn LLM conversations

Scenarios power scripted multi-turn agent loops for AI testing. Each turn advances the scenario state, so you can
specify exactly what the mock LLM returns at each step — first call a tool, next return the final answer, and so on. The
`isolateBy` option lets concurrent sessions (identified by a header, query parameter, or cookie) maintain independent
state.

See [LLM response mocking](llm-response-mocking.md) for the full conversation builder API and per-provider examples.

## Related pages

- The scenarios view of the [Dashboard](dashboard.md) — view and drive a scenario's states and bound mocks from the dashboard,
  without writing any code
- [Response templates](response-templates.md) — read captured scenario state back into a dynamic response with the
  `scenario` helper (capture → template value reuse)
- [Verification](verification.md) — assert the requests your code under test sent at each step of a scenario
- [LLM response mocking](llm-response-mocking.md) — use scenarios to script multi-turn AI agent conversations

---

*Derived from MockServer's documentation, [Stateful Scenarios](https://www.mock-server.com/mock_server/stateful_scenarios.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
