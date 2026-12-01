# Chaos orchestrators

Driving mock-server's service-scoped chaos from a chaos-engineering orchestrator: the inject, verify, revert pattern,
and recipes for Chaos Toolkit, AWS FIS, Azure Chaos Studio, LitmusChaos and any scheduler.

mock-server is a controllable fault-injection point: its service-scoped chaos control plane ([Chaos testing](chaos-testing.md)) lets you
break an upstream host with a single HTTP call and revert it with another. That makes it straightforward to drive from
any chaos-engineering orchestrator — the orchestrator owns the experiment timeline, mock-server applies the fault.

## The integration pattern

Every orchestrator integration is the same three moves against `PUT /mockserver/serviceChaos`:

1.  **Inject** at the start of the experiment — register a chaos profile for the target host, *with a `ttlMillis`*.
2.  **Verify** your steady-state hypothesis — does the application degrade gracefully (retries, fallback, circuit
    breaker) while the dependency is broken?
3.  **Revert** at the end — clear the chaos (and the TTL guarantees it reverts even if this step never runs).

```bash
# 1. inject — break payments.svc for the planned 5-minute experiment window
curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos \
  -H 'Content-Type: application/json' \
  -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3,"latency":{"timeUnit":"MILLISECONDS","value":500}},"ttlMillis":300000}'

# 2. verify — your orchestrator runs its steady-state probes against the app here

# 3. revert — clear the chaos (TTL already guarantees auto-revert as a backstop)
curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos \
  -H 'Content-Type: application/json' \
  -d '{"host":"payments.svc","remove":true}'
```

**Always set `ttlMillis` when an orchestrator owns the experiment.** Orchestrators crash, time out, get cancelled, and
sometimes skip their rollback step. The TTL is a **dead-man's switch**: mock-server reverts the fault on its own after
the window elapses, so a failed experiment can never leave a dependency permanently broken. Match the TTL to (or
slightly above) the experiment's planned duration. See [Chaos testing](chaos-testing.md#service-scoped-chaos).

**Clustered deployments:** when mock-server runs as a clustered HA fleet ([Centralised deployment](centralised-deployment.md)), service-scoped
HTTP, TCP and gRPC chaos registrations **replicate across all nodes**. A single control-plane call to any node breaks
the host for the whole fleet, and the clear (or TTL auto-revert) reverts it fleet-wide — so your orchestrator does not
need to address every node individually. See [Chaos testing](chaos-testing.md#fleet-wide-chaos-in-a-clustered-deployment).

## Chaos Toolkit

[Chaos Toolkit](https://chaostoolkit.org) experiments map cleanly onto the inject/verify/revert pattern: the `method`
registers the chaos, the `steady-state-hypothesis` asserts the application copes, and `rollbacks` clears it. The
built-in `http` provider sends the control-plane call directly — no custom extension needed.

```json
{
  "title": "Payments API tolerates a flaky upstream",
  "description": "Inject 30% 503s + 500ms latency into payments.svc and assert the checkout still succeeds",
  "steady-state-hypothesis": {
    "title": "Checkout stays healthy",
    "probes": [
      {
        "type": "probe",
        "name": "checkout-returns-2xx",
        "tolerance": 200,
        "provider": { "type": "http", "url": "http://app:8080/checkout/health", "method": "GET" }
      }
    ]
  },
  "method": [
    {
      "type": "action",
      "name": "break-payments-upstream",
      "provider": {
        "type": "http",
        "url": "http://mockserver:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": {
          "host": "payments.svc",
          "chaos": { "errorStatus": 503, "errorProbability": 0.3, "latency": { "timeUnit": "MILLISECONDS", "value": 500 } },
          "ttlMillis": 300000
        }
      },
      "pauses": { "after": 60 }
    }
  ],
  "rollbacks": [
    {
      "type": "action",
      "name": "heal-payments-upstream",
      "provider": {
        "type": "http",
        "url": "http://mockserver:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": { "host": "payments.svc", "remove": true }
      }
    }
  ]
}
```

The `Content-Type: application/json` header is what makes the built-in `http` provider send `arguments` as the JSON
request body (rather than form data) on a `PUT` — so the chaos profile reaches mock-server as the JSON it expects. The
`ttlMillis` of `300000` means that even if the run is interrupted before `rollbacks` executes, the chaos reverts after
five minutes.

## AWS Fault Injection Service (FIS)

[AWS FIS](https://docs.aws.amazon.com/fis/) has no generic HTTP action, so wrap the control-plane call in an SSM
`RunShellScript` document run against the host (EC2 instance or container task) that can reach mock-server. FIS stop
conditions and timeouts halt the experiment but do not roll back an already-executed SSM command, so they will not undo
a registered fault — the `ttlMillis` (matched to the action `duration`) is the backstop that guarantees recovery.

```json
{
  "description": "Break payments.svc via mock-server for 5 minutes",
  "actions": {
    "break-payments-upstream": {
      "actionId": "aws:ssm:send-command",
      "parameters": {
        "documentArn": "arn:aws:ssm:us-east-1::document/AWS-RunShellScript",
        "duration": "PT5M",
        "documentParameters": "{\"commands\":[\"curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos -H 'Content-Type: application/json' -d '{\\\"host\\\":\\\"payments.svc\\\",\\\"chaos\\\":{\\\"errorStatus\\\":503,\\\"errorProbability\\\":0.3},\\\"ttlMillis\\\":300000}'\"]}"
      },
      "targets": { "Instances": "mockserver-host" }
    }
  },
  "targets": {
    "mockserver-host": {
      "resourceType": "aws:ec2:instance",
      "resourceTags": { "Name": "mockserver" },
      "selectionMode": "ALL"
    }
  },
  "stopConditions": [
    { "source": "aws:cloudwatch:alarm", "value": "arn:aws:cloudwatch:us-east-1:111122223333:alarm:checkout-error-rate" }
  ],
  "roleArn": "arn:aws:iam::111122223333:role/fis-mockserver-role"
}
```

The `PT5M` action duration and the `ttlMillis` of `300000` are deliberately the same: when the CloudWatch stop condition
fires (or the duration elapses), the TTL has mock-server revert the fault without needing a second SSM command.

## Azure Chaos Studio

[Azure Chaos Studio](https://learn.microsoft.com/azure/chaos-studio/) likewise has no generic HTTP fault, so trigger the
control-plane call from a step it can drive — an Azure Automation runbook, a Logic App, or a pipeline task wrapped
around the Chaos Studio experiment. As with FIS, set a `ttlMillis` so the fault reverts even if the runbook or pipeline
does not reach its cleanup step.

An Azure Automation PowerShell runbook step:

```powershell
Invoke-RestMethod -Method Put `
  -Uri "http://mockserver:1080/mockserver/serviceChaos" `
  -ContentType "application/json" `
  -Body '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
```

Or an Azure Pipelines / GitHub Actions step around the experiment:

```yaml
- script: |
    curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos \
      -H 'Content-Type: application/json' \
      -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
  displayName: "Inject upstream chaos (auto-reverts in 5m)"
```

## LitmusChaos (bring your own chaos)

[LitmusChaos](https://litmuschaos.io) probes can both drive and verify the experiment. A `cmdProbe` in `SOT` (Start Of
Test) mode registers the chaos, an `httpProbe` verifies the application still serves traffic, and a second `cmdProbe` in
`EOT` (End Of Test) mode clears it. The `ttlMillis` covers the case where the experiment pod is evicted before the EOT
probe runs.

```yaml
probe:
  - name: inject-mockserver-chaos
    type: cmdProbe
    mode: SOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos -H 'Content-Type: application/json' -d '{\"host\":\"payments.svc\",\"chaos\":{\"errorStatus\":503,\"errorProbability\":0.3},\"ttlMillis\":300000}'"
      source:
        image: "curlimages/curl:latest"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
  - name: checkout-stays-healthy
    type: httpProbe
    mode: Continuous
    httpProbe/inputs:
      url: "http://app:8080/checkout/health"
      method:
        get:
          criteria: "=="
          responseCode: "200"
    runProperties:
      probeTimeout: 5s
      interval: 5s
  - name: clear-mockserver-chaos
    type: cmdProbe
    mode: EOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos -H 'Content-Type: application/json' -d '{\"clear\":true}'"
      source:
        image: "curlimages/curl:latest"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
```

## Any scheduler or pipeline

Because the integration point is a single HTTP call with a built-in safety timer, you do not need a dedicated chaos
platform at all. A cron job, a CI pipeline, a k6 `setup()`/`teardown()`, an AWS Step Functions state, a Gremlin scenario
hook, or a load-test harness can each drive a game-day exercise with one `curl`:

```bash
# a self-contained, self-healing game-day fault: one call, auto-reverts in 10 minutes
curl -sf -X PUT http://mockserver:1080/mockserver/serviceChaos \
  -H 'Content-Type: application/json' \
  -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.5,"latency":{"timeUnit":"MILLISECONDS","value":1000}},"ttlMillis":600000}'
```

## Observing the experiment

While an experiment runs you can confirm what is active and watch the countdown:

```bash
# shows each registered host, its profile, and the remaining TTL countdown
curl -sf http://mockserver:1080/mockserver/serviceChaos
# -> { "services": { "payments.svc": { ... } }, "ttlRemainingMillis": { "payments.svc": 248123 } }
```

When [metrics are enabled](configuration.md), the `mock_server_active_service_chaos` Prometheus gauge reports, per fault
type, how many active service-scoped chaos profiles inject that fault — it is labelled by `fault_type`, so one host
configured with both error and latency contributes to two series and the per-type counts may sum to more than the number
of registered hosts. Because every series drops to 0 as profiles are cleared or their TTLs lapse,
`sum(mock_server_active_service_chaos) > 0` is a natural alert for "a chaos experiment is still live" — a useful guard
against an orchestrator that forgot to clean up. See [Chaos testing](chaos-testing.md#observability).

## Related pages

- [Chaos testing](chaos-testing.md) — chaos profile fields, service-scoped chaos, and the TTL dead-man's switch
- [Chaos proxy in Kubernetes](chaos-kubernetes.md) — deploy mock-server in-path as a reverse, egress, or sidecar proxy
- [Dashboard](dashboard.md) — the Chaos tab for registering, watching and clearing service-scoped chaos by hand
- [Configuration](configuration.md) — control-plane authentication and metrics configuration

## FAQ

### How do I drive mock-server's chaos from an external chaos engineering tool?

Any orchestrator that can make an HTTP call (or run a shell step) can drive mock-server's service-scoped chaos through
`PUT /mockserver/serviceChaos`. Register a chaos profile for an upstream host at the start of the experiment, run your
steady-state checks, then clear it at the end. Always include a `ttlMillis` so the fault auto-reverts even if the
orchestrator never sends the clear. See [The integration pattern](#the-integration-pattern) above.

### What happens if my chaos experiment crashes before it removes the fault?

Add a `ttlMillis` (time-to-live) to the registration. mock-server auto-reverts the chaos that many milliseconds after it
is registered, so the injected fault self-heals even if the orchestrator crashes, times out, or its rollback step never
runs. This dead-man's-switch is the recommended safety net for every orchestrator integration.

### Does AWS FIS or Azure Chaos Studio have a native mock-server fault?

No. Neither has a generic HTTP action, so you wrap a control-plane call in a step they can run — an SSM `RunShellScript`
document for [AWS FIS](#aws-fault-injection-service-fis), or an Azure Automation runbook / pipeline step for [Azure
Chaos Studio](#azure-chaos-studio). Because those tools cannot guarantee a rollback step runs, set a `ttlMillis` matched
to the experiment duration so mock-server reverts the fault on its own.

### How do I call the chaos control plane when authentication is enabled?

The `/mockserver/serviceChaos` endpoint is protected by control-plane authentication when it is configured (mTLS or a
JWT). Supply the same credentials your other control-plane calls use — for a JWT, add an `Authorization: Bearer <token>`
header to the `curl` / HTTP request. See [Control plane authentication](control-plane-auth.md).

---

*Derived from MockServer's documentation, [Driving MockServer from Chaos Orchestrators](https://www.mock-server.com/mock_server/chaos_testing_orchestrators.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
