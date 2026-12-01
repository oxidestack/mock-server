# Load injection performance

How much outbound load one instance of the server can inject into a target with its
[load scenarios](load-injection.md), and how to scale that injection across many instances. Injection is independent
per instance: to drive more load than one instance gives, run several in parallel and add up their metrics.

> [!WARNING]
> **Differs from MockServer.** MockServer's page publishes its own figures: a per-instance injection ceiling for a
> simple GET and for a templated POST, the cores an instance uses at that ceiling, an aggregate scaling sweep across
> injectors on one host, and a sizing rule and worked example built on those numbers. Those are MockServer's JVM's and
> are not repeated here. This server's injection rate is not measured yet: the
> [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page measures it serving as a mock, not
> injecting. Until a figure is published there, this page says how to measure the rate for your own scenario.

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

| Page | Question it answers |
| --- | --- |
| [Performance](performance.md) | How much traffic can one instance **serve** as a mock? |
| [Load injection](load-injection.md) | How do I **drive** load from the server? |
| Load injection performance (this page) | How much load can the server **inject**, and how does it scale? |

This page is about the server as a **load generator**: how much outbound traffic its load scenarios can *inject*
into a target, and how to scale that injection. (For how much traffic a single instance can *serve* as a mock, see
[Performance](performance.md).) A single instance is a self-contained, bounded load generator; to drive more load you
run many instances together and aggregate their metrics. [How injection performance is
measured](#how-injection-performance-is-measured) gives the method.

What bounds one instance, and how to scale past it:

- **Per-instance ceiling:** with its safety caps raised, one instance reaches a per-instance injection ceiling. Past
  that ceiling, a higher offered arrival rate no longer turns into more injected throughput; iterations that cannot
  start are counted as `droppedIterations` and as `mock_server_load_throttled`. Where the ceiling lies depends on the
  machine and on the scenario: [measure it](#measure-your-own-scenarios-per-instance-rate).
- **Size by instances, and measure how cores change it:** the server runs on a pool of worker threads, one per CPU by
  default (`nioEventLoopThreadCount` sets the number, [Performance](performance.md)), and a load run's dispatch shares
  them with whatever else the instance serves. Measure the ceiling at the core count you give an injector before you
  decide between more cores per instance and more instances.
- **Scales by adding instances:** injection is independent per instance, so running **N instances in parallel** on the
  same scenario multiplies injected throughput until something they share (the host's cores, its network, the
  target) saturates. Spread injectors across machines or pods to go further.
- **Aggregate and target metrics give the full picture:** each instance exposes `mock_server_load_*` Prometheus
  metrics; scrape them all and aggregate by `run_id` for the total injected rate, and capture your
  **system under test's** metrics too, so you can see what it actually absorbed (see
  [Scaling load injection across many instances](#scaling-load-injection-across-many-instances)).

**There is no built-in cross-node coordinator:** running many injectors in parallel is a *deployment pattern* you
orchestrate (Docker Compose, a Kubernetes `Deployment` with `replicaCount: N`, or a Job started together), not a
turnkey feature. Each instance is a capable, observable injector; you fan out the launch and aggregate the metrics.
See [Caveats and limits](#caveats-and-limits).

## Performance at a glance

As you raise the offered arrival rate on a single instance, achieved injected throughput tracks it until the instance
reaches its per-instance ceiling, then plateaus: offering more arrival rate beyond that point does not inject more
traffic, it is throttled. A heavier request (a templated body, captures, a feeder) does more work per request and caps
lower than a bare GET.

No figure for this server is published yet. To see the curve for your machine and scenario, run the measurement in
[Measure your own scenario's per-instance rate](#measure-your-own-scenarios-per-instance-rate) at several offered
rates and record, for each, the offered rate, the achieved rate, the injector's CPU, the throttled count and the
errors ([Detailed results](#detailed-results) has the table to fill in).

## Scaling load injection across many instances

The architecture is deliberately simple: **N instances each run the same load scenario against the same target**,
started together, each injecting up to its own per-instance ceiling. A Prometheus server scrapes every instance, and
you aggregate the per-instance `mock_server_load_*` series into one total injected rate. The injectors do not talk to
each other (there is no coordinator), so the only things you orchestrate are **launch** (start them together) and
**aggregation** (sum their metrics). Four steps:

### 1. Raise the per-instance safety caps

A single instance is deliberately bounded by safety caps so the feature cannot overload the server itself (see
[Safety caps](load-injection.md#safety-caps)). To push injection throughput you **raise them on purpose**: the live
caps that gate dispatch are the requests-per-second token bucket and the in-flight semaphore; the per-scenario caps
gate validation:

```text
# Raise the caps on every injector so one instance can push hard
docker run -p 1080:1080 \
  -e MOCKSERVER_LOAD_GENERATION_ENABLED=true \
  -e MOCKSERVER_METRICS_ENABLED=true \
  -e MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_RATE=100000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS=5000 \
  -e MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS=2000 \
  quay.io/oxidestack/mock-server:9.2.0-rc.1
```

| Environment variable | Default | Why raise it for injection |
| --- | --- | --- |
| `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | 500 | Live token bucket at dispatch: the hard ceiling on injected requests a second for the instance. Raise it above your target per-instance rate. |
| `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | 5000 | Maximum arrival rate (iterations a second) a `RATE` stage may request: raise it so the open-model stage is allowed to ask for the throughput you want. |
| `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | 200 | Live in-flight semaphore: raise it so concurrency is not the bottleneck before CPU is. |
| `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | 50 | Maximum concurrent virtual users: raise it for higher-concurrency closed-model (`VU`) injection. |

These caps are **safety limits you are deliberately relaxing**, not performance switches. With them raised, the
instance's own dispatch path becomes the bottleneck, which is the per-instance ceiling you then scale out from by
adding instances.

### 2. Deploy N injectors

**Docker Compose:** run the injector as a service and scale it to N replicas next to Prometheus (MockServer's
repository has an injection harness for this, `mockserver-performance-test/stack/inject/`, with an Envoy sink; this
repository has none, so the service names below are yours):

```text
docker compose up -d --scale injector=8 prometheus
```

**Kubernetes and Helm:** run the injectors as a Deployment with N replicas and the raised caps as environment, then
trigger them with a REST fan-out. This project's chart takes extra environment entries in `app.extraEnv`
([Kubernetes](kubernetes.md)):

```text
# Deploy N injectors with raised caps (this project's Helm chart)
helm upgrade --install injectors oci://quay.io/oxidestack/charts/mock-server --version 9.2.0-rc.1 \
  --set replicaCount=8 \
  --set 'app.extraEnv[0].name=MOCKSERVER_LOAD_GENERATION_ENABLED' --set-string 'app.extraEnv[0].value=true' \
  --set 'app.extraEnv[1].name=MOCKSERVER_METRICS_ENABLED' --set-string 'app.extraEnv[1].value=true' \
  --set 'app.extraEnv[2].name=MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND' --set-string 'app.extraEnv[2].value=100000' \
  --set 'app.extraEnv[3].name=MOCKSERVER_LOAD_GENERATION_MAX_RATE' --set-string 'app.extraEnv[3].value=100000' \
  --set 'app.extraEnv[4].name=MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS' --set-string 'app.extraEnv[4].value=5000' \
  --set 'app.extraEnv[5].name=MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS' --set-string 'app.extraEnv[5].value=2000'
```

> [!WARNING]
> **Differs from MockServer.** MockServer's page sets the environment with its chart's `env` list
> (`--set 'env[0].name=…'`); this project's chart takes it as `app.extraEnv`.

The replicas here are independent injectors: each runs its own scenario and keeps its own registry. They share
nothing, so they need no clustering.

### 3. Load the scenario on every instance and trigger a synchronized start

Load (register) the same scenario on every injector, then **trigger them all together**. A small shared
`startDelayMillis` on the scenario means every instance begins its load at the same offset, absorbing the jitter of
the fan-out so the injectors ramp as one. The scenario is an ordinary load scenario aimed at your target (or at a sink
for a calibration run):

```text
# Fan out the SAME scenario to every injector (replace with your instance addresses)
INJECTORS="http://injector-0:1080 http://injector-1:1080 http://injector-2:1080"

SCENARIO='{
  "name": "inject-target",
  "startDelayMillis": 2000,
  "profile": { "stages": [ { "type": "RATE", "rate": 40000, "durationMillis": 120000 } ] },
  "steps": [
    {
      "request": {
        "method": "GET",
        "path": "/api/orders/$iteration.index",
        "headers": { "Host": ["target.svc:8080"] },
        "socketAddress": { "host": "target.svc", "port": 8080, "scheme": "HTTP" }
      }
    }
  ]
}'

# 1. LOAD (register) on every instance
for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario" \
    -H "Content-Type: application/json" -d "$SCENARIO" >/dev/null
done

# 2. TRIGGER all instances together — the shared startDelayMillis aligns the start
for url in $INJECTORS; do
  curl -s -X PUT "$url/mockserver/loadScenario/start" \
    -d '{ "name": "inject-target" }' >/dev/null &
done
wait
```

### 4. Aggregate by `run_id` in Prometheus, and capture the target too

Each instance exposes the `mock_server_load_*` family on `GET /mockserver/metrics` (it needs `metricsEnabled=true`).
The `run_id` label is a **fresh UUID per trigger**, so when Prometheus scrapes N instances together you can both
**distinguish** each instance's run and **aggregate** across them. The total injected rate for the scenario is the
sum of the per-instance rates:

```text
# Total injected requests/sec across ALL instances for one scenario
sum(rate(mock_server_load_requests_total{scenario="inject-target"}[1m]))

# Per-instance injected requests/sec — one series per instance via run_id
sum by (run_id) (rate(mock_server_load_requests_total{scenario="inject-target"}[1m]))

# Prove the injectors are not throttled (should be ~0 if caps are high enough)
sum(rate(mock_server_load_throttled_total{scenario="inject-target"}[1m]))
```

Counters are exposed with a `_total` suffix in Prometheus (so `mock_server_load_requests` is queried as
`mock_server_load_requests_total`). Always capture metrics from the **system under test** alongside the injectors:
the injected rate tells you what you sent, the target's own metrics tell you what it absorbed and how it behaved.
[Observability and metrics](load-injection.md#observability-and-metrics) has the full metric catalogue and label set.

## How injection performance is measured

A measurement of injection has to make the **injector the provable bottleneck**: otherwise you are measuring the
target, not the load generator. The principles, which MockServer's harness follows and a measurement of this server
should too:

- **An absorbing sink.** The injectors drive an endpoint that answers `200` at once with no upstream call: an
  [Envoy](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/direct_response_filter)
  `direct_response`, or another instance of this server with one expectation that answers `200`. The sink must
  absorb far more than the injectors produce, so that any plateau in achieved throughput is the *injector*
  saturating, not the sink. Give the sink its own cores (or its own machine).
- **Caps raised out of the way.** Every injector runs with the requests-a-second, rate, in-flight and virtual-user caps
  raised well above the target rate (see [step 1](#1-raise-the-per-instance-safety-caps)), so the measured ceiling is
  the instance's own dispatch path, not a deliberate safety limit.
- **Cores pinned and varied.** Run the injector limited to 1, 2, 4 and 8 cores in turn (`docker run --cpus`) and
  record both the ceiling and the cores it uses at each, to see whether more cores per instance raise its throughput
  or only more instances do.
- **Throttle and error assertions.** A run is valid only if `mock_server_load_throttled_total` stays near 0 (the
  instance was not rate-limited or in-flight-capped) and `mock_server_load_errors_total` stays near 0 (no failed
  sends). A non-zero throttle count means a cap, not the dispatch path, was the bottleneck: discard the run.
- **Sink cross-check.** Compare the traffic the sink reports receiving with the traffic the injectors report sending
  (`mock_server_load_requests_total`); the two must agree, confirming the injected count is real and nothing was
  silently dropped. A sink that is this server reports it on its own `GET /mockserver/metrics`
  (`mock_server_requests_received_total`).
- **Scaling sweep.** Repeat the single-instance calibration at 1, 2, 4, 8… instances against the same sink and plot
  the summed injected rate against the ideal N× line.

## Detailed results

No results for this server are recorded yet. A run records two tables, the single-instance ceiling and the aggregate
scaling, in this shape:

### Single-instance injection ceiling

Offered arrival rate against achieved injected throughput for a single injector with caps raised, driving the sink,
once for a simple GET and once for a heavier request (a 1 KB templated POST with a feeder, for example):

| offered rate (req/s) | achieved injected (req/s) | injector cores used | throttled | errors |
| --- | --- | --- | --- | --- |
| … | … | … | … | … |

Achieved throughput tracks the offered rate until the instance's dispatch path saturates, then plateaus. A plateau
with zero throttling and zero errors is the instance's ceiling; one with throttling is a cap.

### Aggregate scaling across instances

Summed injected throughput as the number of parallel injectors grows, each running the same scenario against the same
sink, aggregated by `run_id`:

| instances | aggregate injected (req/s) | per-instance (req/s) | vs ideal N× |
| --- | --- | --- | --- |
| … | … | … | … |

Where the line bends away from N× on one host, the host (its cores, the shared sink, its network) has saturated, not
the injection: to go further, **fan out across machines or pods** (the deployment pattern above), where each host
carries its own band.

## How many instances do you need?

The unit you scale with is the **instance**: once you know the rate one instance sustains for your scenario, at the
cores you give it, size by counting instances:

```text
instances ≈ desired_rps / per_instance_rate
```

Per-instance throughput depends on contention: a lone instance on a host reaches more than one packed alongside
others on the same host. Measure the per-instance rate the way you will deploy (the same cores, the same packing),
then watch the fleet's aggregate and add instances until you reach the target:

```text
# Total injected requests/sec across the whole fleet
sum(rate(mock_server_load_requests_total{scenario="inject-target"}[1m]))
```

### Worked example: inject 100,000 req/s

Measure the rate one instance of your deployment sustains for your scenario, `R` requests a second, with zero
throttling and zero errors. You need about `100000 / R` instances, spread across as many machines as it takes for
the aggregate on each to stay on the near-linear part of its scaling line. Then verify empirically: watch the fleet
aggregate (the query above) and add instances until it reaches 100,000. A **heavier or templated workload injects less
per instance**, so it needs proportionally more instances for the same total, which is why you size on *your*
measured per-instance rate, not on a bare-GET figure.

### Measure your own scenario's per-instance rate

The simplest scenario, a bare GET, gives the highest per-instance rate. Real scenarios do more work per request,
which lowers the per-instance rate and so raises the instance count you need. The things that push it down:

- larger or multiple request bodies;
- heavier templating (more Velocity logic, bigger rendered output);
- multi-step iterations, and captures or feeders that read and bind data per request;
- TLS to the target (encryption per connection and per request);
- real upstream latency, which is special: latency raises the number of *concurrent* in-flight requests
  (`concurrency ≈ rate × latency`), which drives memory. Size the in-flight cap and the memory for that concurrency
  as well as the instance count for the rate.

So don't guess your per-instance rate: **measure it**. Run *your* scenario against a sink, read the rate of
`mock_server_load_requests_total` one instance sustains, check that `mock_server_load_throttled_total` and
`mock_server_load_errors_total` stayed at zero, and divide your target by the rate to get the instance count.

A small run shows the readings. Here the server is its own sink (a step with no `socketAddress` or `Host` header is
sent to the server itself), with one expectation answering `200`; for a real measurement the sink is a separate
instance on its own cores and the rate is far higher:

```bash
# The sink: an expectation that answers 200 at once
curl -X PUT "http://localhost:1080/mockserver/expectation" -d '{
  "httpRequest": { "path": "/sink" },
  "httpResponse": { "statusCode": 200 }
}'

# Register and start a 3 second run at 20 iterations a second
curl -X PUT "http://localhost:1080/mockserver/loadScenario" -d '{
  "name": "calibrate",
  "profile": { "stages": [ { "type": "RATE", "rate": 20, "durationMillis": 3000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/sink" } } ]
}'
curl -X PUT "http://localhost:1080/mockserver/loadScenario/start" -d '{ "name": "calibrate" }'
sleep 4
```

When the run has finished, its status gives the requests sent, the failures and the dropped iterations, and the
metrics give the same counts per label:

```bash
curl "http://localhost:1080/mockserver/loadScenario/calibrate"
curl "http://localhost:1080/mockserver/metrics" | grep -E '^mock_server_load_(requests|throttled|errors)_total'
```

The achieved rate is `requestsSent` divided by the run's duration (`GET /mockserver/loadScenario/calibrate/report`
gives `durationMillis`), or the Prometheus `rate()` of `mock_server_load_requests_total` while a longer run holds its
stage.

### Keep the connection pool warm for high-rate injection

For high-rate injection, enable the **keep-warm forward connection pool** (`forwardConnectionPoolKeepAlive=true`) so
the injector reuses connections to the target instead of opening a fresh one per request. Without it, an instance
driving a fast target spends its time setting up connections, not dispatching requests, and that, not the dispatch
path, becomes the bottleneck. Measure with the setting you will deploy. The trade-off is more simultaneously open
connections to the target, so size the target and any intermediaries accordingly.

## Caveats and limits

- **The per-instance caps are deliberate safety limits.** The defaults (`loadGenerationMaxRequestsPerSecond=500`,
  `loadGenerationMaxRate=5000`, `loadGenerationMaxInFlightRequests=200`, `loadGenerationMaxVirtualUsers=50`) exist
  so the load feature cannot accidentally overload a server that is also mocking traffic. High-rate injection assumes
  you have **raised them on purpose** on dedicated injector instances.
- **There is no built-in cross-node coordinator.** Running N injectors in parallel is a deployment pattern you
  orchestrate: the server does not elect a leader, shard the rate or aggregate metrics for you. You start the
  instances together (Docker Compose, a Kubernetes `Deployment` with `replicaCount: N`, a Job) and aggregate their
  `mock_server_load_*` series yourself in Prometheus by `run_id`.
- **The target must out-scale the injectors, or you measure the target.** A calibration run uses a sink precisely so
  the sink is never the bottleneck. Against a real system under test, the limiting factor is usually the target, not
  the injector, which is the point of a load test, but it means the injected rate and the target's served rate can
  diverge. Always read both.
- **Figures are hardware- and scenario-dependent.** A per-instance rate holds for the machine, the cores, the packing
  and the request shape it was measured with; aggregate throughput scales with the number of instances *and* with how
  well you spread them across hosts; and the per-instance rate falls as your requests get heavier (larger bodies, more
  templating, captures and feeders, TLS, real upstream latency). Treat a per-instance figure as a starting point and
  measure your own.

## Related pages

- [Load injection](load-injection.md) — how to build, run and observe the load scenarios that this page scales out
- [Performance](performance.md) — how much traffic a single instance can *serve* as a mock (the other side of
  performance), with the [Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) page's measured figures
- [Centralised deployment](centralised-deployment.md) — running the server as a cluster behind a load balancer for serving scale and high
  availability
- [Chaos testing](chaos-testing.md) — inject faults alongside load to verify resilience under stress

---

*Derived from MockServer's documentation, [Load Injection Performance](https://www.mock-server.com/mock_server/load_injection_performance.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See
[NOTICE](../../NOTICE).*
