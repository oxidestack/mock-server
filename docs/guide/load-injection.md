# Load injection

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/load-injection.md) · [中文](../i18n/zh/guide/load-injection.md) · [Español](../i18n/es/guide/load-injection.md)
<!-- languages:end -->

mock-server can send load as well as answer it. A **load scenario** names the requests to send and how many virtual
users or iterations a second to send them with; the server runs it, measures every response, and tells you whether
your latency and error budgets held. The same server can mock the dependencies of the service under test and add
faults to them while the load runs ([Chaos testing](chaos-testing.md)), so one control plane drives the whole test.

| Page | Question it answers |
| --- | --- |
| [Performance](performance.md) | How much traffic can one instance **serve** as a mock? |
| Load injection (this page) | How do I **send** load from the server? |
| [Load injection performance](load-injection-performance.md) | How much load can the server **send**, and how does it scale? |

The examples on this page load-test the inventory service of [Getting started](getting-started.md): its `GET
/inventory/42` answers the stock of item 42. Here mock-server plays the service too, so the examples run on one machine;
in a real test the steps name your service instead ([Aim the steps at your service](#aim-the-steps-at-your-service)).

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team -->

## Run a first load test

Start the server with load generation turned on. Registering a scenario is always allowed; starting one answers
`403 Forbidden` until `loadGenerationEnabled` is `true`:

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_LOAD_GENERATION_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

Give the inventory service its answer, so that the load has something to hit:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"sku\": \"42\", \"inStock\": 3}"
  }
}'
```

Then register a scenario, start it, and read its progress. This one ramps from 1 to 5 virtual users over two seconds,
holds 5 for two more, and has each virtual user ask for item 42 and wait 100 ms before it asks again. The `Host` header
sends the requests to the server itself:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.load.LoadProfile;
import org.mockserver.load.LoadScenario;
import org.mockserver.load.LoadStage;
import org.mockserver.load.LoadStep;
import org.mockserver.model.Delay;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

LoadScenario scenario = LoadScenario.loadScenario("inventory-smoke")
    .withProfile(LoadProfile.of(
        LoadStage.rampVus(1, 5, 2000),
        LoadStage.constantVus(5, 2000)))
    .withSteps(
        LoadStep.loadStep(request()
                .withMethod("GET")
                .withPath("/inventory/42")
                .withHeader("Host", "localhost:1080"))
            .withThinkTime(Delay.milliseconds(100)));

mockServer.loadScenario(scenario);                // registered: LOADED, nothing sent yet
mockServer.startLoadScenarios("inventory-smoke");
String status = mockServer.getLoadScenario("inventory-smoke");          // JSON, while it runs
String report = mockServer.getLoadScenarioReport("inventory-smoke");    // JSON, once it has run
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.loadScenario({
  name: 'inventory-smoke',
  profile: {
    stages: [
      { type: 'VU', startVus: 1, endVus: 5, durationMillis: 2000 },
      { type: 'VU', vus: 5, durationMillis: 2000 },
    ],
  },
  steps: [
    {
      request: { method: 'GET', path: '/inventory/42', headers: { Host: ['localhost:1080'] } },
      thinkTime: { timeUnit: 'MILLISECONDS', value: 100 },
    },
  ],
});
await mockServer.startLoadScenarios('inventory-smoke');
const status = await mockServer.getLoadScenario('inventory-smoke');
console.log(status.state); // RUNNING, then COMPLETED
const report = await mockServer.getLoadScenarioReport('inventory-smoke');
```

**Python**

```python
from mockserver import MockServerClient

mock_server = MockServerClient("localhost", 1080)

mock_server.load_scenario({
    "name": "inventory-smoke",
    "profile": {"stages": [
        {"type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000},
        {"type": "VU", "vus": 5, "durationMillis": 2000},
    ]},
    "steps": [{
        "request": {"method": "GET", "path": "/inventory/42", "headers": {"Host": ["localhost:1080"]}},
        "thinkTime": {"timeUnit": "MILLISECONDS", "value": 100},
    }],
})
mock_server.start_load_scenarios("inventory-smoke")
status = mock_server.get_load_scenario("inventory-smoke")
print(status["state"])  # RUNNING, then COMPLETED
report = mock_server.get_load_scenario_report("inventory-smoke")
```

**REST API**

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-smoke",
  "profile": { "stages": [
    { "type": "VU", "startVus": 1, "endVus": 5, "durationMillis": 2000 },
    { "type": "VU", "vus": 5, "durationMillis": 2000 }
  ] },
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "thinkTime": { "timeUnit": "MILLISECONDS", "value": 100 }
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-smoke" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke | jq '{state, stageIndex, currentVus, requestsSent, failed}'
```

<!-- /tabs -->

Registering answers `{ "status": "loaded", "name": "inventory-smoke", "state": "LOADED" }`, starting
`"state": "RUNNING"`. A second into the run, the status shows the ramp under way:

```text
{
  "state": "RUNNING",
  "stageIndex": 0,
  "currentVus": 3,
  "requestsSent": 22,
  "failed": 0
}
```

When the four seconds are over, the run is `COMPLETED`, and its report sums it up:

```bash
sleep 4
curl -s http://localhost:1080/mockserver/loadScenario/inventory-smoke/report | jq '{state, counts, latencyMillis}'
```

```text
{
  "state": "COMPLETED",
  "counts": {
    "requestsSent": 155,
    "succeeded": 155,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  },
  "latencyMillis": {
    "p50": 0,
    "p95": 1,
    "p99": 5,
    "p999": 10
  }
}
```

A request **fails** when it gets no response (a refused connection, a timeout, a host that does not resolve, a
destination the [forward checks](#aim-the-steps-at-your-service) refuse) or a `5xx`; every other response counts as succeeded. To check more than that, add [checks](#check-the-responses).

## How a scenario runs

Scenarios live in a **registry**, by name. Registering one stores it and sends nothing; starting runs it; a run that
ends keeps its last status until the scenario is started again, replaced or deleted.

```mermaid
stateDiagram-v2
    accTitle: The states of a load scenario
    [*] --> LOADED: PUT /mockserver/loadScenario
    LOADED --> PENDING: start, with startDelayMillis
    LOADED --> RUNNING: start
    PENDING --> RUNNING: the delay has passed
    RUNNING --> COMPLETED: the stages are over, maxRequests reached, or the feeder ran out
    RUNNING --> STOPPED: stop, or a failed threshold with abortOnFail
    PENDING --> STOPPED: stop
    COMPLETED --> RUNNING: start again
    STOPPED --> RUNNING: start again
    COMPLETED --> [*]: DELETE
    STOPPED --> [*]: DELETE
```

A scenario has **steps**, the requests to send, and a **profile**, the stages that say how much load to put on them
over time. Each **virtual user** runs **iterations**: in each, it sends the steps in order (or one of them, with
[weighted selection](#mix-several-requests)). For every step of an iteration:

```mermaid
flowchart TD
    accTitle: What happens to each step of an iteration
    R[Render path, headers and body with the iteration's variables] --> C{In-flight and requests-a-second caps allow it?}
    C -->|no| D[Count a dropped iteration]
    C -->|yes| S[Send it to its destination]
    S --> M[Record latency, status, bytes]
    M --> K[Evaluate the step's checks]
    K --> P[Run its captures]
    P --> T[Wait its thinkTime, then the next step]
```

## When to use load scenarios

Load scenarios are one more control-plane call for a team that already uses mock-server: they mock the dependencies,
send the load, add faults and judge the result from the same server. A dedicated load tool such as k6, Gatling or
JMeter suits a test that needs scripting beyond templates, a protocol mock-server does not send, or a large
coordinated fleet of injectors.

| Need | Load scenarios | k6, Gatling, JMeter |
| --- | --- | --- |
| mock the dependencies and send load from one control plane | yes | a separate mock server alongside |
| add latency, errors and outages while the load runs | yes, [chaos](chaos-testing.md) on the same server | a separate fault injector |
| a pass or fail verdict on latency and error budgets | yes: thresholds, `verifySLO`, a JUnit report | built in, or scripted |
| the injector's metrics beside the service's | `mock_server_load_*` over Prometheus and OpenTelemetry | a metrics pipeline to wire up |
| many injectors | several instances started together ([Load injection performance](load-injection-performance.md)) | a clustered mode, or the same pattern |

## Aim the steps at your service

A step's request goes to:

1. its `socketAddress`, when it has one: `{ "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }` (`HTTPS` for
   TLS; the port defaults to 80, or 443 for `HTTPS`);
2. else the host and port of its `Host` header.

A step with neither is not sent: it fails as a `connection` error. The examples on this page set
`"Host": ["localhost:1080"]` to reach the server; for your service, name it:

```json
{
  "request": {
    "method": "GET",
    "path": "/inventory/42",
    "headers": { "Host": ["inventory.svc:8080"] },
    "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
  }
}
```

The requests go out through the server's forwarding client, so its settings apply: connection pooling
(`forwardConnectionPoolKeepAlive`), timeouts, and the certificates trusted for HTTPS
([Configuration](configuration.md)). A request a step sends to the server's own port is received like any other request:
it can match an expectation, and it is recorded, so `verify`, `retrieve` and [Generate from recorded
traffic](#from-recorded-traffic) see it.

A step's destination is checked as a forward's is. With `forwardProxyBlockPrivateNetworks=true`, or
`forwardProxyAllowedHosts` / `forwardProxyDeniedHosts` set, a step to a destination they refuse (a loopback, private or
link-local address, the cloud metadata endpoint, a host the lists refuse) is not sent; a plain HTTP step sent through
[`forwardHttpProxy`](configuration.md#http-proxy-for-forwarded-requests) is refused for its `Host` header as well. It fails as a `blocked` error,
and the first refusal of each run is logged on the console at WARN:
`load scenario:<name> request blocked by SSRF policy:<reason>`.

## Shape the load

### Stages

The profile is a list of `stages`, run one after another; the run lasts as long as their durations added up. A stage
is one of:

- **`VU`, closed model.** Holds or ramps a number of concurrent virtual users, each running iterations back to back.
  The request rate is what the service sustains: it answers *how does the service behave with N clients?*
- **`RATE`, open model.** Holds or ramps an arrival rate, in iterations a second. Iterations start on schedule however
  slowly the service answers, with as many virtual users as that takes, up to the stage's `maxVus`. It answers *how
  does the service behave at R requests a second?*, and shows queues building and the latency tail growing.
- **`PAUSE`.** Sends nothing for its duration, while the virtual users finish; for example to let the service recover
  between a spike and a soak.

A stage holds a value (`vus`, `rate`) or ramps between two (`startVus` and `endVus`, `startRate` and `endRate`) along
a `curve`: `LINEAR` (the default), `QUADRATIC` (slow at first, then faster) or `EXPONENTIAL` (steeper still, and
correct from a start of zero). This profile warms up with 2 virtual users, pauses, ramps the arrival rate from 5 to 20
a second, and holds it:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-soak",
  "profile": { "stages": [
    { "type": "VU", "vus": 2, "durationMillis": 1000 },
    { "type": "PAUSE", "durationMillis": 500 },
    { "type": "RATE", "startRate": 5, "endRate": 20, "durationMillis": 1000, "curve": "EXPONENTIAL", "maxVus": 10 },
    { "type": "RATE", "rate": 20, "durationMillis": 1000 }
  ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

When a `RATE` stage cannot start its iterations within `maxVus` (50 by default, the virtual-user cap), the
shortfall is counted as throttled, with the reason `rate_limit`.

### Named shapes

A `shape` in place of `stages` describes a common pattern in one object, and expands into stages when the scenario is
registered. `metric` says what it drives: `VU` or `RATE`.

| `type` | The pattern | Fields |
| --- | --- | --- |
| `SPIKE` | ramp from a baseline to a peak, hold, ramp down, and optionally hold the baseline to watch recovery | `baseline`, `peak`, `rampUpMillis`, `holdMillis`, `rampDownMillis`, `recoveryHoldMillis`, `curve` |
| `STAIRS` | hold steps, each `step` higher than the last, to find where the service starts to suffer | `start`, `step`, `steps`, `stepDurationMillis` |
| `RAMP_HOLD` | ramp from zero to a target, then hold it | `target`, `rampMillis`, `holdMillis`, `curve` |

A spike from 2 to 20 requests a second and back:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-spike",
  "profile": { "shape": {
    "type": "SPIKE", "metric": "RATE", "baseline": 2, "peak": 20,
    "rampUpMillis": 1000, "holdMillis": 1000, "rampDownMillis": 1000, "recoveryHoldMillis": 1000
  } },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

When a profile has both, its `stages` win. A shape counts against the stage cap as the stages it expands into, so a
`STAIRS` of 25 steps is refused with `400` and
`'profile.shape' expands to 25 stages, which exceeds the maximum of 20`. No shape expands beyond 10,000 stages,
whatever the cap.

### Pacing and think time

- **`thinkTime`** on a step waits after it, before the next step, like a user reading a page:
  `{ "timeUnit": "MILLISECONDS", "value": 100 }`. The wait holds no thread.
- **`pacing`** on the scenario sets how often a virtual user may start an iteration, so a fast service does not make
  it loop faster than you intend. It applies to `VU` stages; `RATE` stages set their own pace.

| `pacing.mode` | `value` | Each virtual user |
| --- | --- | --- |
| `NONE` (the default) | — | starts its next iteration at once |
| `CONSTANT_PACING` | milliseconds | starts an iteration at most every `value` ms |
| `CONSTANT_THROUGHPUT` | iterations a second | runs at most `value` iterations a second (a cycle of 1000 / `value` ms) |

The cycle counts the whole iteration, think times included, and only delays the start of the next one: an iteration
that overran its cycle is followed at once. Two virtual users paced at 500 ms send about eight requests in two
seconds:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-paced",
  "pacing": { "mode": "CONSTANT_PACING", "value": 500 },
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 2000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

### Start, stop and limit runs

`start` takes one name or several; they run side by side, each from its own `startDelayMillis`. A scenario with a delay
is `PENDING` until the delay has passed:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "names": ["inventory-soak", "inventory-paced"] }'
```

`stop` takes `{ "name": … }`, `{ "names": [ … ] }`, `{ "all": true }` or an empty body, which stops them all. A stopped
scenario stays registered, `STOPPED`, and can be started again:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/stop -d '{ "all": true }'
```

- **A budget.** `maxRequests` ends the run once that many requests have been sent, before its stages are over.
- **Replace and delete.** Registering a name again replaces its definition. `DELETE /mockserver/loadScenario/<name>`
  removes one scenario, `DELETE /mockserver/loadScenario` all of them, stopping what runs first.
- **At start-up.** `loadScenarioInitializationJsonPath` names a JSON file with an array of scenarios, registered
  (`LOADED`, not running) when the server starts. A definition that is not valid is logged and skipped.

## Vary the data

### Template variables

The `path`, the `body` and the header values of every step are rendered as templates for each iteration, so each
request can carry different data. `templateType` sets the engine for the whole scenario: `VELOCITY` (the default,
`$iteration.index`) or `MUSTACHE` (`{{iteration.index}}`); `JAVASCRIPT` is refused with `400`. A field with no template
in it is sent as it is. [Response templates](response-templates.md) describes both engines. Each iteration has:

| Variable | Velocity | Mustache | Value |
| --- | --- | --- | --- |
| `index` | `$iteration.index` | `{{iteration.index}}` | the iteration's number across all virtual users, from 0 |
| `vuId` | `$iteration.vuId` | `{{iteration.vuId}}` | the virtual user's number, from 0 |
| `vuIteration` | `$iteration.vuIteration` | `{{iteration.vuIteration}}` | the iteration's number within its virtual user, from 0 |
| `elapsedMillis` | `$iteration.elapsedMillis` | `{{iteration.elapsedMillis}}` | milliseconds since the run started |
| `count` | `$iteration.count` | `{{iteration.count}}` | requests sent so far, by every virtual user |
| `data` | `$iteration.data.sku` | `{{iteration.data.sku}}` | the [feeder](#feed-rows-of-test-data)'s row, by column |
| `captured` | `$iteration.captured.token` | `{{iteration.captured.token}}` | values [captured](#pass-a-value-from-one-step-to-the-next) by earlier steps |

### Feed rows of test data

A `feeder` gives each iteration one row of a table, as `iteration.data`. Give the rows inline as `rows`, an array of
objects, or as `data` with a `format` of `CSV` or `JSON`, parsed when the scenario is registered; with both, `rows`
wins. The `strategy` picks the row:

| `strategy` | Row for each iteration | When the rows run out |
| --- | --- | --- |
| `CIRCULAR` (the default) | the next, by iteration number | starts again from the first |
| `RANDOM` | any, at random | never |
| `SEQUENTIAL` | each row once, in order | the run completes |

This one asks for three items, one each, and then completes:

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/.*" },
  "httpResponse": { "statusCode": 200, "body": "{\"inStock\": 1}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-skus",
  "templateType": "MUSTACHE",
  "feeder": { "strategy": "SEQUENTIAL", "format": "CSV", "data": "sku,warehouse\n42,north\n7,south\n13,north" },
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 5000 } ] },
  "steps": [ { "request": {
    "method": "GET",
    "path": "/inventory/{{iteration.data.sku}}",
    "headers": { "Host": ["localhost:1080"], "X-Warehouse": ["{{iteration.data.warehouse}}"] }
  } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-skus" }'
sleep 1
curl -s http://localhost:1080/mockserver/loadScenario/inventory-skus | jq '{state, requestsSent}'
```

```text
{
  "state": "COMPLETED",
  "requestsSent": 3
}
```

The server received `GET /inventory/42`, `/inventory/7` and `/inventory/13`, each with its warehouse in `X-Warehouse`.

### Pass a value from one step to the next

A step's `captures` take a value from its response and keep it, by name, for the later steps of the same iteration;
the next iteration, and every other virtual user, starts without it. The classic case is a login that returns a token:

| `source` | `expression` | Captures |
| --- | --- | --- |
| `BODY_JSONPATH` | a JSONPath | its result in the body; a list of one element gives that element |
| `HEADER` | a header name | the header's first value |
| `BODY_REGEX` | a regular expression | its first group, in the first match in the body |

A capture never fails the run: when nothing matches, the variable takes the capture's `defaultValue`, or stays unset.

```bash
curl -s -X PUT http://localhost:1080/mockserver/expectation -o /dev/null -d '{
  "httpRequest": { "method": "POST", "path": "/auth/login" },
  "httpResponse": { "statusCode": 200, "body": "{\"accessToken\": \"t-8f2c\"}" }
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "login-then-stock",
  "templateType": "MUSTACHE",
  "maxRequests": 2,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 3000 } ] },
  "steps": [
    {
      "name": "login",
      "request": {
        "method": "POST", "path": "/auth/login",
        "headers": { "Host": ["localhost:1080"] },
        "body": "{\"user\": \"picker-{{iteration.vuId}}\"}"
      },
      "captures": [ { "name": "token", "source": "BODY_JSONPATH", "expression": "$.accessToken" } ]
    },
    {
      "name": "stock",
      "request": {
        "method": "GET", "path": "/inventory/42",
        "headers": { "Host": ["localhost:1080"], "Authorization": ["Bearer {{iteration.captured.token}}"] }
      }
    }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "login-then-stock" }'
sleep 1
```

The stock request arrives with the token the login answered:

```bash
curl -s -X PUT http://localhost:1080/mockserver/retrieve?type=REQUESTS \
  -d '{ "path": "/inventory/42", "headers": { "Authorization": ["Bearer .*"] } }' | jq -c '.[0].headers.Authorization'
```

```text
["Bearer t-8f2c"]
```

## Mix several requests

By default an iteration sends all its steps in order (`stepSelection: SEQUENTIAL`), like a user's journey. With
`stepSelection: WEIGHTED`, an iteration sends one step, picked at random in proportion to the steps' `weight` (1 when
absent; it must be above 0). This models a mix of traffic in one scenario, here 70% stock lookups, 20% searches and 10%
reservations:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-mix",
  "stepSelection": "WEIGHTED",
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 1000 } ] },
  "steps": [
    { "name": "stock",   "weight": 7, "request": { "method": "GET",  "path": "/inventory/42",      "headers": { "Host": ["localhost:1080"] } } },
    { "name": "search",  "weight": 2, "request": { "method": "GET",  "path": "/inventory?q=bolts", "headers": { "Host": ["localhost:1080"] } } },
    { "name": "reserve", "weight": 1, "request": { "method": "POST", "path": "/reservations",      "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
```

An iteration still takes one feeder row, and pacing times its one step. Captures have no later step to feed.

## Check the responses

A load test that only counts errors passes while the service answers `200` with the wrong body. A step's `checks`
assert something of each response, the way a k6 `check` does:

| Field | Values | Meaning |
| --- | --- | --- |
| `source` | `STATUS`, `HEADER` (with `headerName`), `BODY_JSONPATH` (with `jsonPath`) | what to read from the response |
| `comparator` | `EQUALS`, `NOT_EQUALS`, `CONTAINS`, `MATCHES`, `GT`, `LT`, `GTE`, `LTE` | how to compare it; `MATCHES` is a full-match regular expression; `GT`, `LT`, `GTE` and `LTE` compare numbers, and fail when either side is not one |
| `value` | text | what to compare it with |

A check never fails its request: it counts a pass or a fail, in the metric `mock_server_load_checks` (`outcome` `pass`
or `fail`), in the run's `checkResults`, and in the threshold `CHECK_FAILURE_RATE`. A check that cannot be evaluated
(a JSONPath that does not apply, no response at all) counts as failed.

This scenario checks each answer's status, its content type, and that more than five items are in stock, with a
threshold that fails the run when more than 1% of checks fail:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-checked",
  "profile": { "stages": [ { "type": "RATE", "rate": 10, "durationMillis": 2000 } ] },
  "thresholds": [
    { "metric": "CHECK_FAILURE_RATE", "comparator": "LESS_THAN", "threshold": 0.01 },
    { "metric": "LATENCY_P99", "comparator": "LESS_THAN", "threshold": 500 }
  ],
  "steps": [ {
    "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } },
    "checks": [
      { "source": "STATUS", "comparator": "EQUALS", "value": "200" },
      { "source": "HEADER", "headerName": "Content-Type", "comparator": "CONTAINS", "value": "application/json" },
      { "source": "BODY_JSONPATH", "jsonPath": "$.inStock", "comparator": "GT", "value": "5" }
    ]
  } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-checked" }'
sleep 3
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq '{state, verdict, checkResults}'
```

No request failed, yet item 42 has only 3 in stock, so a third of the checks failed and the run's verdict is `FAIL`:

```text
{
  "state": "COMPLETED",
  "verdict": "FAIL",
  "checkResults": [
    { "step": "0", "source": "HEADER", "detail": "Content-Type", "comparator": "CONTAINS", "value": "application/json", "passed": 19, "failed": 0 },
    { "step": "0", "source": "STATUS", "comparator": "EQUALS", "value": "200", "passed": 19, "failed": 0 },
    { "step": "0", "source": "BODY_JSONPATH", "detail": "$.inStock", "comparator": "GT", "value": "5", "passed": 0, "failed": 19 }
  ]
}
```

## Pass or fail a run

### Thresholds

A scenario's `thresholds` are judged while it runs, on that run's own measurements, and give it a **verdict**: `PASS`
while every threshold holds, `FAIL` once one does not. The verdict is `null` until the first response, so no run fails
on no data.

| Field | Values |
| --- | --- |
| `metric` | `LATENCY_P50`, `LATENCY_P95`, `LATENCY_P99`, `LATENCY_P999` (milliseconds), `ERROR_RATE` (0 to 1), `THROUGHPUT_RPS` (requests a second), `CHECK_FAILURE_RATE` (0 to 1; 0 when no check ran) |
| `comparator` | `LESS_THAN`, `LESS_THAN_OR_EQUAL`, `GREATER_THAN`, `GREATER_THAN_OR_EQUAL` |
| `threshold` | the number to compare with |

With `abortOnFail: true`, a `FAIL` stops the run at once: it ends `STOPPED`, with `abortedByThreshold` set. A run
without it always finishes its stages and reports its final verdict. `abortGraceMillis` holds the abort back for the
run's first milliseconds, so that a noisy start cannot end it; the verdict is still reported meanwhile. The run's
`thresholdResults` give each threshold's observed value and whether it held.

### In a CI job

Wait for the run to end, then read its verdict, or have the report as JUnit XML for the CI's test report. In test code:

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertFalse;

String report = mockServer.getLoadScenarioReport("inventory-checked", "junit");
java.nio.file.Files.writeString(java.nio.file.Path.of("target/load-report.xml"), report);
assertFalse(report.contains("<failure"), report);
```

**JavaScript**

```javascript
const report = await mockServer.getLoadScenarioReport('inventory-checked');
expect(report.verdict).not.toBe('FAIL');
```

**Python**

```python
report = mock_server.get_load_scenario_report("inventory-checked")
assert report["verdict"] != "FAIL", report
```

**REST API**

```bash
curl -s "http://localhost:1080/mockserver/loadScenario/inventory-checked/report?format=junit" -o load-report.xml
curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked/report | jq -r .verdict
```

<!-- /tabs -->

From a shell, poll until the run has ended and turn the verdict into the exit status:

```bash
until [ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .state)" != RUNNING ]; do sleep 1; done
[ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .verdict)" != FAIL ] || echo "load test failed"
```

### The report

`GET /mockserver/loadScenario/<name>/report` reports the run as it stands while it runs, and as it ended afterwards; it
answers `404` for a scenario that never ran.

- **JSON**, by default: `scenario`, `runId`, `state`, `verdict`, `abortedByThreshold`; `timing` (`startedAtEpochMillis`,
  `endedAtEpochMillis`, `durationMillis`); `counts` (`requestsSent`, `succeeded`, `failed`, `droppedIterations`,
  `errorRate`); `latencyMillis` (`p50`, `p95`, `p99`, `p999`); `thresholdResults` and `checkResults`.
- **JUnit XML**, with `?format=junit`: a `<testsuite name="load:<name>">` with the counts and percentiles as
  `<properties>`, one `<testcase>` for each threshold and each check, with a `<failure>` when it did not hold, and a
  `<testcase name="run completed">` that fails when the run ended with a `FAIL` verdict, was stopped by a threshold, or
  stopped with failed requests. For the run above:

```text
<testcase name="threshold: CHECK_FAILURE_RATE LESS_THAN 0.01">
  <failure message="observed 0.3333333333333333 LESS_THAN 0.01 not satisfied"/>
</testcase>
<testcase name="check: step 0 BODY_JSONPATH $.inStock GT 5" assertions="19">
  <failure message="19 of 19 evaluations failed"/>
</testcase>
<testcase name="run completed">
  <failure message="run finished with a FAIL threshold verdict"/>
  <system-out>requestsSent=19 succeeded=19 failed=0 errorRate=0 p95Millis=0 p99Millis=1</system-out>
</testcase>
```

### Service level objectives over the run

With `sloTrackingEnabled=true`, every response a load step receives is also a sample for `PUT /mockserver/verifySLO`,
under the `FORWARD` scope, by target host, together with the server's proxied traffic. After a run, assert your
objectives over a window that covers it, and only it, so that other traffic does not count:

```bash
curl -s -X PUT http://localhost:1080/mockserver/verifySLO -d '{
  "name": "inventory-slo",
  "window": { "type": "LOOKBACK", "lookbackMillis": 60000 },
  "minimumSampleCount": 10,
  "objectives": [
    { "sli": "LATENCY_P95", "comparator": "LESS_THAN", "threshold": 200.0 },
    { "sli": "ERROR_RATE", "comparator": "LESS_THAN_OR_EQUAL", "threshold": 0.01 }
  ]
}' | jq '{result, sampleCount}'
```

The verification answers `200` with `"result": "PASS"` when the objectives held, `406` with `FAIL` when not.
`upstreamHosts` narrows it to the hosts you name. [Chaos testing](chaos-testing.md) has `verifySLO` in full: its
windows, its measures and its answer.

## Generate a scenario

Two endpoints write a scenario for you, register it `LOADED`, and answer it, to read and edit before you start it.
Neither sends anything, and both work with load generation off.

### From an OpenAPI specification

`PUT /mockserver/loadScenario/generateFromOpenAPI` makes one step for each operation of a specification, with an
example body and its `Content-Type` for an operation that takes a body, as [OpenAPI and WSDL](openapi.md) makes
expectations from it.

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | yes | the scenario's name |
| `specUrlOrPayload` | yes | the specification, inline (JSON or YAML) or as a URL or a file path |
| `target` | no | `{ host, port, scheme }` for every step; else the specification's first `servers` entry; else the steps have only a path |
| `profile` | no | the profile; 5 virtual users for 30 seconds when absent |

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromOpenAPI -d '{
  "name": "inventory-api",
  "specUrlOrPayload": {
    "openapi": "3.0.0",
    "info": { "title": "Inventory", "version": "1" },
    "servers": [ { "url": "http://inventory.svc:8080" } ],
    "paths": { "/inventory/{sku}": { "get": {
      "operationId": "getStock",
      "parameters": [ { "name": "sku", "in": "path", "required": true, "schema": { "type": "string" } } ],
      "responses": { "200": { "description": "the stock" } }
    } } }
  }
}' | jq -c '.scenario.steps'
```

```text
[{"name":"getStock","request":{"method":"GET","path":"/inventory/{sku}","headers":{"Host":["inventory.svc:8080"]},"secure":false}}]
```

The path keeps its parameter: edit it, or make it a template, before you start the scenario. A request without
`name` or `specUrlOrPayload`, a specification that does not parse or has no operations, or a scenario that is not valid
answers `400`.

### From recorded traffic

`PUT /mockserver/loadScenario/generateFromRecording` makes a scenario from the requests the server has recorded, such
as real traffic it proxied ([Record and replay](record-and-replay.md)): record, then replay the traffic's shape as load.

| `mode` | Steps |
| --- | --- |
| `VERBATIM` (the default) | one for each recorded request, in order, with its own path, headers and body; `maxSteps` keeps the first N |
| `TEMPLATIZED` | one for each route (`/inventory/42` and `/inventory/7` are one route, `GET /inventory/{id}`), most used first, each with its number of requests as `weight`, and `stepSelection: WEIGHTED`, so the load has the recorded mix |

The other fields are `name` (required), `requestFilter` (a request matcher: only the requests it matches), `maxSteps`,
`target` (for every step; else each request keeps its own destination) and `profile` (5 virtual users for 30 seconds
when absent). After the runs above, the recorded inventory requests make one weighted route:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromRecording -d '{
  "name": "replay-inventory",
  "mode": "TEMPLATIZED",
  "requestFilter": { "path": "/inventory/.*" }
}' | jq -c '[.scenario.steps[] | {name, weight}], .scenario.stepSelection'
```

A missing `name`, an unknown `mode` or a scenario that is not valid answers `400`. When nothing has been recorded,
or nothing the filter matches, it answers `409 Conflict`: record some traffic first.

## Watch a run

`GET /mockserver/loadScenario/<name>` answers a scenario's definition, its state, and the status of its current or
last run; `GET /mockserver/loadScenario` lists every scenario, as `scenarios`. The status:

| Field | Meaning |
| --- | --- |
| `state` | `LOADED`, `PENDING`, `RUNNING`, `COMPLETED` or `STOPPED` |
| `stageIndex`, `stageType`, `currentTarget` | the stage running, its type, and the virtual users or rate it aims at now |
| `currentVus` | the virtual users running |
| `requestsSent`, `succeeded`, `failed` | the requests so far |
| `p50Millis`, `p95Millis`, `p99Millis`, `p999Millis` | latency percentiles |
| `droppedIterations` | iterations that were due but not sent, because a cap held them back |
| `verdict`, `abortedByThreshold`, `thresholdResults`, `checkResults` | the [pass or fail](#pass-or-fail-a-run) |
| `runId`, `startedAt`, `endedAt`, `elapsedMillis` | the run |

**Latency counts from when an iteration was due**, not from when its request was sent, so time spent waiting for an
in-flight slot or for the requests-a-second budget counts, as it would for a real client waiting in a queue. Without
that, a generator that falls behind under a `RATE` stage reports latency that is too low and hides the queue. The
percentiles come from a histogram of the run's own, kept whether or not metrics are on. A `droppedIterations` above
zero means the scenario did not sustain the load it asked for.

### In the dashboard

The [dashboard](dashboard.md)'s **Performance** view does all of this without JSON. It needs
`loadGenerationEnabled=true`, and shows the flag to set until it is. It has two tabs over the registry:

- **Run & monitor** lists each scenario with its state, requests sent, error rate and active virtual users, with
  Start, Stop, Edit and Remove. For each running scenario it shows its stage, elapsed time, active virtual users,
  requests sent, succeeded and failed, error rate and p95, and a chart of requests a second, virtual users, in-flight
  requests and p50, p95 and p99 over the run, from the `mock_server_load_*` metrics (it needs `metricsEnabled=true`).
- **Create / edit** builds a scenario in a form: template type, labels, `maxRequests`, the stages, and the steps
  (method, path, target, templated body and headers, think time). **Load** registers it; **Load & Run** also starts it.
  Editing a registered scenario loads it back into the form.

## Observability and metrics

Every request a load step sends is measured in the `mock_server_load_*` metrics, which the server exports both ways
it exports its other metrics:

| Channel | Turn it on | Read it |
| --- | --- | --- |
| Prometheus | `metricsEnabled=true` | `GET /mockserver/metrics`, which answers `404` while metrics are off |
| OpenTelemetry | `otelEndpoint` (the collector, `http://collector:4318`) and `otelMetricsEnabled=true` | pushed every `otelMetricsExportIntervalSeconds` (60 by default) to any OTLP backend |

Chart them beside your service's own metrics, so that a latency or error spike can be told to be the injector's or
the service's. [Observability](observability.md) configures both channels.

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="30ad24cf-ea8b-4889-bd6b-0acb29f81dc0",scenario="inventory-smoke",status_class="2xx",step="0"} 155.0
```

| Metric | Type | Measures |
| --- | --- | --- |
| `mock_server_load_request_duration_seconds` | histogram | each request's latency, counted from when it was due |
| `mock_server_load_requests` | counter | requests completed |
| `mock_server_load_request_bytes`, `mock_server_load_response_bytes` | counter | body bytes sent and received |
| `mock_server_load_iterations` | counter | iterations completed (labels `scenario`, `run_id`) |
| `mock_server_load_checks` | counter | checks evaluated (labels `scenario`, `run_id`, `step`, `outcome`) |
| `mock_server_load_throttled` | counter | requests a cap held back; `reason` is `inflight_cap` or `rate_limit` |
| `mock_server_load_errors` | counter | failed requests; `kind` is `timeout` (no connection or response in time), `connection` (another failure to get a response), `blocked` (a destination the forward checks refused, not sent), `http_5xx`, or `render` (a template that did not render) |
| `mock_server_load_active_vus` | gauge | virtual users running |
| `mock_server_load_inflight_requests` | gauge | requests awaiting their response |

A counter appears once it has counted something, and Prometheus names it with `_total`
(`mock_server_load_errors_total`). The per-request metrics carry six labels:

| Label | Value |
| --- | --- |
| `scenario` | the scenario's name |
| `run_id` | a UUID for each start of the scenario, so one run's series stay apart |
| `step` | the step's `name`, else its number from 0 |
| `route` | the step's `name`, else its path with numbers and UUIDs as `{id}` (`/inventory/{id}`) |
| `method` | the request's method |
| `status_class` | `2xx`, `3xx`, `4xx`, `5xx`, or `unknown` when there was no response |

### Your own labels

`labels` on the scenario, and on a step (which wins for that step), add your own dimensions, such as a team or an
environment. Prometheus fixes a metric's labels when it is first registered, so it shows only the label names listed
in `loadGenerationMetricLabels`, set at start-up (`MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team`); OpenTelemetry
receives every label as an attribute:

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-labelled",
  "labels": { "team": "fulfilment", "env": "staging" },
  "maxRequests": 5,
  "profile": { "stages": [ { "type": "VU", "vus": 1, "durationMillis": 1000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-labelled" }'
sleep 1
curl -s http://localhost:1080/mockserver/metrics | grep 'scenario="inventory-labelled"' | grep -c 'team="fulfilment"'
```

### Exemplars

When a step's request carries a valid W3C `traceparent` header, fixed or templated, the latency histogram keeps its
trace id as an exemplar, so a latency spike in Grafana links to the trace of a request in it.

### Queries

```text
# p95 latency of each run
histogram_quantile(0.95, sum by (le, scenario, run_id) (rate(mock_server_load_request_duration_seconds_bucket[1m])))

# failed requests a second, by kind
sum by (kind) (rate(mock_server_load_errors_total[1m]))

# is a cap holding the scenario back?
sum by (reason) (rate(mock_server_load_throttled_total[1m]))
```

### The event log

`loadGenerationSuppressEventLog` (`true` by default) is read and reported, and changes nothing: the requests a scenario
sends are not entries of the sending server's event log, and a request sent to the server's own port is received, and
recorded, like any other.

## Safety caps

Load generation is bounded, so that a scenario cannot overload the server that sends it, nor its machine. A scenario
that asks for more than a cap is refused with `400` and a message naming the cap; the caps on sending hold requests
back and count them as dropped and throttled. Raise a cap on purpose, on an instance that does nothing else
([Load injection performance](load-injection-performance.md)).

| Cap | Property | Default | Applied |
| --- | --- | --- | --- |
| starting runs at all | `loadGenerationEnabled` | `false` | `start` answers `403` |
| scenarios running at once (`PENDING` and `RUNNING`) | `loadGenerationMaxConcurrentScenarios` | 10 | `start` answers `400` |
| virtual users | `loadGenerationMaxVirtualUsers` | 50 | on registering; a `RATE` stage's `maxVus` by default |
| arrival rate of a `RATE` stage | `loadGenerationMaxRate` | 5000 a second | on registering |
| stages | `loadGenerationMaxStages` | 20 | on registering |
| steps | `loadGenerationMaxSteps` | 50 | on registering |
| total duration of the stages | `loadGenerationMaxDurationMillis` | 3,600,000 (an hour) | on registering |
| requests in flight, per run | `loadGenerationMaxInFlightRequests` | 200 | while sending: throttled, `inflight_cap` |
| requests a second, per run | `loadGenerationMaxRequestsPerSecond` | 500 | while sending: throttled, `rate_limit` |

## Reference

### Endpoints

Every endpoint is part of the control plane, and requires its credentials when [control plane
authentication](control-plane-auth.md) is on.

| Method and path | Does | Answers |
| --- | --- | --- |
| `PUT /mockserver/loadScenario` | registers a scenario, or replaces the one of that name | `200` `{ status: "loaded", name, state }`; `400` when not valid |
| `GET /mockserver/loadScenario` | lists every scenario with its status | `200` `{ scenarios: [ … ] }` |
| `GET /mockserver/loadScenario/<name>` | one scenario: definition, state, status | `200`; `404` when not registered |
| `GET /mockserver/loadScenario/<name>/report` | the run's report; `?format=junit` for JUnit XML | `200`; `404` when it never ran |
| `PUT /mockserver/loadScenario/start` | starts `{ name }` or `{ names: [ … ] }` | `200` with each name's state; `403` with load generation off; `404` for an unknown name; `400` past the concurrency cap |
| `PUT /mockserver/loadScenario/stop` | stops `{ name }`, `{ names }`, `{ all: true }`, or all with no body | `200` with each name's state |
| `DELETE /mockserver/loadScenario/<name>` | stops and removes one scenario | `200` |
| `DELETE /mockserver/loadScenario` | stops and removes every scenario | `200` |
| `PUT /mockserver/loadScenario/generateFromOpenAPI` | [generates](#from-an-openapi-specification) and registers a scenario | `200` with the scenario; `400` |
| `PUT /mockserver/loadScenario/generateFromRecording` | [generates](#from-recorded-traffic) and registers a scenario | `200` with the scenario; `400`; `409` with nothing recorded |

### Scenario

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | yes | the registry key; in the status, the metrics and the log |
| `steps` | yes | the [steps](#step), at most `loadGenerationMaxSteps` |
| `profile` | yes | `stages`, or a [`shape`](#named-shapes) |
| `startDelayMillis` | no | wait after `start` before the first iteration (`PENDING` meanwhile); 0 by default |
| `templateType` | no | `VELOCITY` (the default) or `MUSTACHE`, for every step |
| `maxRequests` | no | end the run after this many requests |
| `labels` | no | [your own metric labels](#your-own-labels) |
| `thresholds`, `abortOnFail`, `abortGraceMillis` | no | [pass or fail](#thresholds) |
| `pacing` | no | `{ mode, value }`: [pacing](#pacing-and-think-time) |
| `feeder` | no | `{ rows }` or `{ data, format }`, with `strategy`: [rows of test data](#feed-rows-of-test-data) |
| `stepSelection` | no | `SEQUENTIAL` (the default) or `WEIGHTED`: [mix several requests](#mix-several-requests) |

### Step

| Field | Meaning |
| --- | --- |
| `request` | the request, as in an expectation; `path`, `body` and header values are templates; `socketAddress` or `Host` [aims it](#aim-the-steps-at-your-service) |
| `thinkTime` | `{ timeUnit, value }`: wait after the step |
| `name` | the step's name, its `step` and `route` labels |
| `labels` | metric labels for this step, over the scenario's |
| `captures` | `[{ name, source, expression, defaultValue }]`: [pass a value on](#pass-a-value-from-one-step-to-the-next) |
| `checks` | `[{ source, headerName, jsonPath, comparator, value }]`: [check the responses](#check-the-responses) |
| `weight` | the step's share under `WEIGHTED`; 1 by default |

### Stage

| Field | Meaning |
| --- | --- |
| `type` | `VU`, `RATE` or `PAUSE` |
| `durationMillis` | the stage's length, above 0 |
| `vus`; `startVus`, `endVus` | `VU`: hold, or ramp |
| `rate`; `startRate`, `endRate` | `RATE`: hold, or ramp, in iterations a second |
| `curve` | a ramp's shape: `LINEAR`, `QUADRATIC`, `EXPONENTIAL` |
| `maxVus` | `RATE`: the most virtual users to run its iterations; `loadGenerationMaxVirtualUsers` by default |

### Configuration

Each property is `mockserver.<name>` as a system property and `MOCKSERVER_<NAME>` in the environment
(`MOCKSERVER_LOAD_GENERATION_ENABLED`); [Configuration](configuration.md) has every way to set them. Besides the
[caps](#safety-caps):

| Property | Default | Effect |
| --- | --- | --- |
| `loadGenerationMetricLabels` | empty | the label names of `labels` that Prometheus shows, comma-separated; set before the first run |
| `loadScenarioInitializationJsonPath` | empty | a JSON file of scenarios registered at start-up |
| `loadGenerationSuppressEventLog` | `true` | [no effect](#the-event-log) |
| `metricsEnabled`, `otelEndpoint`, `otelMetricsEnabled` | off | the [metrics](#observability-and-metrics) |
| `sloTrackingEnabled` | `false` | record the samples [`verifySLO`](#service-level-objectives-over-the-run) reads |
