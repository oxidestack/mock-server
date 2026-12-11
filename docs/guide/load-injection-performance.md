# Load injection performance

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/load-injection-performance.md) · [中文](../i18n/zh/guide/load-injection-performance.md) · [Español](../i18n/es/guide/load-injection-performance.md)
<!-- languages:end -->

How much load one mock-server can send with its [load scenarios](load-injection.md), how to measure that for your
own scenario, and how to send more by running several instances side by side. The project has not published a
figure for it yet: the [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page measures the server
answering requests, not sending them. This page gives the method.

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

| Page | Question it answers |
| --- | --- |
| [Performance](performance.md) | How much traffic can one instance **serve** as a mock? |
| [Load injection](load-injection.md) | How do I **send** load from the server? |
| Load injection performance (this page) | How much load can the server **send**, and how does it scale? |

The examples follow a team that wants to know how many requests a second an inventory service holds on
`GET /inventory/42`, and so how many injectors it needs to reach its target.

## What limits one instance

An instance sends its scenario's requests up to the first of three limits:

1. **Its safety caps.** Every instance starts with low caps, so that a load run cannot overload a server that also
   answers mocked traffic: 500 requests a second and 200 requests in flight for each run, 50 virtual users, an
   arrival rate of 5,000 iterations a second. An iteration a cap holds back is counted as dropped.
2. **Its CPU.** With the caps raised, the instance's own work of building and sending requests sets its ceiling. It
   shares its worker threads, one per CPU, with whatever else it serves.
3. **The target, or the network.** Past that point, a higher arrival rate sends no more requests: the target or the
   link in between has saturated, and the load test has found what it was looking for.

As you raise the offered rate, the achieved rate follows it up to the instance's ceiling and then stays flat. A
heavier request reaches its ceiling sooner: a larger or templated body, several steps in an iteration, captures and
feeders, TLS to the target. Real latency at the target also raises the number of requests in flight
(`in flight ≈ rate × latency`), and with it memory: size the in-flight cap for that.

## Measure your own scenario

Run your scenario against a target that is never the bottleneck, read how many requests one instance sent, and check
that nothing was held back or failed. Here the server is its own target, so the run fits on one machine: a step is
sent to its `socketAddress` when it has one, else to the host and port of its `Host` header, else to `localhost`
on port 80; so this step names `localhost:1080`.
Start with the expectation the steps will hit:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

Then register a scenario that sends `GET /inventory/42` at 20 iterations a second for three seconds, and start it.
The server must run with `loadGenerationEnabled=true` (`MOCKSERVER_LOAD_GENERATION_ENABLED=true`):

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-calibration",
  "profile": { "stages": [ { "type": "RATE", "rate": 20, "durationMillis": 3000 } ] },
  "steps": [
    { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } }
  ]
}'
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "name": "inventory-calibration" }'
sleep 4
```

When it has finished, its report has the requests sent, the failures, the dropped iterations and the duration:

```bash
curl -s http://localhost:1080/mockserver/loadScenario/inventory-calibration/report | jq '{timing, counts}'
```

```text
{
  "timing": {
    "startedAtEpochMillis": 1796163368261,
    "endedAtEpochMillis": 1796163371264,
    "durationMillis": 3003
  },
  "counts": {
    "requestsSent": 58,
    "succeeded": 58,
    "failed": 0,
    "droppedIterations": 0,
    "errorRate": 0.0
  }
}
```

The achieved rate is `requestsSent` over `durationMillis`: 58 requests in 3 seconds here, about the 20 a second the
stage asked for. The metrics count the same requests, by scenario, route, status class
and run:

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="89978e95-a24b-48a1-8fd5-ea96ed8a3613",scenario="inventory-calibration",status_class="2xx",step="0"} 58.0
```

`mock_server_load_throttled_total` and `mock_server_load_errors_total` appear once something has been held back or
has failed; a clean run has neither.

To find the ceiling, raise the stage's `rate` run by run and record each result:

| Offered rate (req/s) | Achieved rate (req/s) | Injector CPU | Throttled | Errors |
| --- | --- | --- | --- | --- |
| | | | | |

A run counts only when `throttled` and `errors` stay at zero: a run that was throttled measured a cap, not the
instance. The highest achieved rate with both at zero is the ceiling, for that scenario, on that machine, with those
cores.

### Measure it properly

The run above only shows the readings. For a figure you can size on:

- **A separate target that absorbs everything**: an instance of mock-server on its own cores or its own machine,
  with one expectation answering `200`, or an Envoy `direct_response` route. It must take far more than the injectors
  send, so that a flat line is the injector's.
- **Caps raised well above the rate**, as in [Raise the caps](#raise-the-caps).
- **Cores fixed and varied**: run the injector with `docker run --cpus 1`, then 2, 4 and 8, and record the ceiling and
  the cores used each time. This tells you whether to give an instance more cores or to run more instances.
- **The target's count cross-checked**: the requests the target received (`mock_server_requests_received_total` when the
  target is mock-server) must equal the requests the injectors sent.
- **The connection pool kept warm** (`forwardConnectionPoolKeepAlive=true`, below), when the rate is high.
- **The same packing as in production**: an instance alone on a host sends more than one sharing the host with others.

## Raise the caps

The caps are safety limits, set on purpose on a dedicated injector. The first two hold back requests as they are sent;
the other two bound what a scenario may ask for, and a scenario that asks for more is refused when it is registered:

```sh
docker run -d -p 1080:1080 \
  -e MOCKSERVER_LOAD_GENERATION_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS=5000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_RATE=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS=2000 \
  -e MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE=true \
  quay.io/oxidestack/mock-server:9.2.1
```

| Environment variable | Default | What it limits |
| --- | --- | --- |
| `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | `500` | requests sent a second by one run |
| `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | `200` | requests of one run awaiting their response at once |
| `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | `5000` | the arrival rate a `RATE` stage may ask for, in iterations a second |
| `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | `50` | the virtual users a `VU` stage may ask for |
| `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | `false` | not a cap: see below |

Requests to the target reuse pooled connections, but by default only 8 idle connections are kept for each target, and
a run with hundreds of requests in flight closes the rest and opens new ones. With
`forwardConnectionPoolKeepAlive=true` the pool keeps up to `forwardConnectionPoolMaxTotalPerKey` (2,000), so a
high-rate run spends its time sending, not connecting. The cost is that many connections stay open to the target.
[Load injection](load-injection.md) has every load property.

## Send more with several instances

An instance sends only its own load: no instance coordinates another. To send more than one instance can, run N
instances with the same scenario against the same target, start them together, and add up their metrics in
Prometheus:

```mermaid
flowchart TD
    accTitle: Several injectors, started together, send load to one target and are scraped by Prometheus
    Y[Your script] -->|PUT /mockserver/loadScenario/start| I1[injector-0]
    Y -->|PUT /mockserver/loadScenario/start| I2[injector-1]
    Y -->|PUT /mockserver/loadScenario/start| I3[injector-2]
    I1 -->|GET /inventory/42| T[inventory.svc]
    I2 -->|GET /inventory/42| T
    I3 -->|GET /inventory/42| T
    P[Prometheus] -->|GET /mockserver/metrics| I1
    P --> I2
    P --> I3
```

The instances share nothing, so they need no clustering. Launching them together and adding up their metrics is
your deployment's job: Docker Compose, a Kubernetes Deployment, or a Job.

### Deploy the injectors

With Docker Compose, define an `injector` service with the environment above and scale it:

```sh
docker compose up -d --scale injector=8
```

With the project's Helm chart, set the replica count and give the environment in `app.extraEnv`
([Kubernetes](kubernetes.md)):

```sh
helm upgrade --install injectors oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set replicaCount=8 \
  --set 'app.extraEnv[0].name=MOCKSERVER_LOAD_GENERATION_ENABLED' --set-string 'app.extraEnv[0].value=true' \
  --set 'app.extraEnv[1].name=MOCKSERVER_METRICS_ENABLED' --set-string 'app.extraEnv[1].value=true' \
  --set 'app.extraEnv[2].name=MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND' --set-string 'app.extraEnv[2].value=100000' \
  --set 'app.extraEnv[3].name=MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS' --set-string 'app.extraEnv[3].value=5000' \
  --set 'app.extraEnv[4].name=MOCKSERVER_LOAD_GENERATION_MAX_RATE' --set-string 'app.extraEnv[4].value=100000' \
  --set 'app.extraEnv[5].name=MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS' --set-string 'app.extraEnv[5].value=2000'
```

### Start them together

Register the same scenario on every instance, then start them all at once. A `startDelayMillis` on the scenario
delays each run's first iteration by the same amount after its start, which absorbs the time the loop takes to reach
the last instance. A step with a `socketAddress` is sent to that host and port, its `Host` header naming the service:

```bash nocheck
INJECTORS="http://injector-0:1080 http://injector-1:1080 http://injector-2:1080"

SCENARIO='{
  "name": "inventory-peak",
  "startDelayMillis": 2000,
  "profile": { "stages": [ { "type": "RATE", "rate": 4000, "durationMillis": 120000 } ] },
  "steps": [
    {
      "request": {
        "method": "GET",
        "path": "/inventory/42",
        "headers": { "Host": ["inventory.svc:8080"] },
        "socketAddress": { "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }
      }
    }
  ]
}'

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario" -d "$SCENARIO" > /dev/null
done

for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario/start" -d '{ "name": "inventory-peak" }' > /dev/null &
done
wait
```

(The hosts are a cluster's, so the example check does not run it.)

### Add up the metrics

Each start gets a new `run_id`, so the series of each instance stay apart in Prometheus, and adding them gives the
total:

```text
# every injector together, requests a second
sum(rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# one series per injector
sum by (run_id) (rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# should stay at 0: an injector held back by its caps
sum(rate(mock_server_load_throttled_total{scenario="inventory-peak"}[1m]))
```

Read the target's own metrics beside them: the injectors' total is what was sent, the target's what it absorbed.
[Load injection](load-injection.md#observability-and-metrics) has every load metric and label.

### How many instances

Once you have measured one instance's rate `R` for your scenario, deployed as you will deploy it:

```text
instances ≈ target rate / R
```

For 100,000 requests a second and an `R` of 20,000, that is five instances. Spread them over enough machines that no
host saturates, watch the total above, and add instances until it reaches the target. Run the scaling once at 1, 2,
4 and 8 instances and compare the total with N times one instance's rate: where it falls below, a shared resource (the
host's cores, its network, the target) is full, and more instances belong on other machines.

## Where to go next

| To | Read |
| --- | --- |
| write scenarios, stages, steps and thresholds | [Load injection](load-injection.md) |
| see how much traffic the server serves as a mock | [Performance](performance.md) |
| run the server as a cluster behind a load balancer | [Centralised deployment](centralised-deployment.md) |
| add faults to the target while it is under load | [Chaos testing](chaos-testing.md) |
