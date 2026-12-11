# Chaos orchestrators

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/chaos-orchestrators.md) · [中文](../i18n/zh/guide/chaos-orchestrators.md) · [Español](../i18n/es/guide/chaos-orchestrators.md)
<!-- languages:end -->

A chaos experiment breaks a dependency on purpose and checks that your application copes. When mock-server sits in the
path to that dependency ([Chaos proxy in Kubernetes](chaos-kubernetes.md)), one HTTP call breaks it and another heals
it, so any tool that can send an HTTP request or run a shell step can run the experiment: Chaos Toolkit, AWS Fault
Injection Service, Azure Chaos Studio, LitmusChaos, a CI pipeline or a cron job. The tool owns the timeline; mock-server
applies the fault.

The examples on this page break `payments.svc`, the payment service a checkout application calls through mock-server,
and check that checkout stays healthy.

A host's chaos profile applies to the requests a forward expectation sends on to that host, recognised by their `Host`
header, when the expectation has no `chaos` of its own. Requests that no expectation matches, and pass straight
through, are not affected. So mock-server holds an expectation that forwards the payment calls to the real service:

```json expectation
{
  "httpRequest": { "headers": { "Host": ["payments.svc"] } },
  "httpForward": { "host": "payments.svc", "port": 80, "scheme": "HTTP" }
}
```

```mermaid
sequenceDiagram
    accTitle: An orchestrator injects a fault, probes the application, and reverts the fault
    participant O as Orchestrator
    participant M as mock-server
    participant A as Checkout app
    O->>M: PUT /mockserver/serviceChaos (payments.svc, ttlMillis)
    M-->>O: 200 registered
    O->>A: steady-state probe
    A->>M: POST payments.svc/charges
    M-->>A: 503 for 30% of requests, 500 ms late
    A-->>O: still 200
    O->>M: PUT /mockserver/serviceChaos (remove)
    M-->>O: 200 removed
```

## Inject, check, revert

Every experiment is the same three steps against `PUT /mockserver/serviceChaos`.

**Inject.** Register a chaos profile for the dependency's host, with a time to live. This one answers 30% of the
requests to `payments.svc` with `503` and delays them by 500 ms, for at most five minutes:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
  },
  "ttlMillis": 300000
}'
```

```text
{
  "status" : "registered",
  "host" : "payments.svc",
  "ttlMillis" : 300000
}
```

**Check.** The orchestrator runs its steady-state probes against the application: does checkout still answer, through
retries, a fallback or a circuit breaker, while payments fail?

**Revert.** Remove the profile:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "host": "payments.svc", "remove": true }'
```

`{ "clear": true }` in place of `host` and `remove` removes the profiles of every host.

### Always set a time to live

Orchestrators crash, time out, are cancelled, and skip their rollback. With `ttlMillis`, mock-server removes the profile
on its own once that many milliseconds have passed since it was registered, so a failed experiment cannot leave the
dependency broken. Set it to the experiment's planned length, or a little more. Every recipe below sets it.

### One call for a cluster

When mock-server runs as a cluster with replicated state ([Centralised deployment](centralised-deployment.md)), a
profile registered on any node applies on every node, and removing it, or its time to live running out, removes it
everywhere. The orchestrator calls one node.

### With control plane authentication

When the control plane requires credentials ([Control plane authentication](control-plane-auth.md)),
`/mockserver/serviceChaos` requires them too. Send what your other control-plane calls send: a client certificate, or
`Authorization: Bearer <token>`.

## Chaos Toolkit

A [Chaos Toolkit](https://chaostoolkit.org) experiment has the three steps built in: the `method` injects, the
`steady-state-hypothesis` checks, and the `rollbacks` revert. Its built-in `http` provider makes the calls, and the
`Content-Type: application/json` header makes it send `arguments` as the JSON body:

```json
{
  "title": "Checkout survives a flaky payment service",
  "description": "30% of payment calls fail with 503 and all are 500 ms late; checkout must stay healthy",
  "steady-state-hypothesis": {
    "title": "Checkout answers 200",
    "probes": [
      {
        "type": "probe",
        "name": "checkout-health",
        "tolerance": 200,
        "provider": { "type": "http", "url": "http://checkout:8080/health", "method": "GET" }
      }
    ]
  },
  "method": [
    {
      "type": "action",
      "name": "break-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": {
          "host": "payments.svc",
          "chaos": {
            "errorStatus": 503,
            "errorProbability": 0.3,
            "latency": { "timeUnit": "MILLISECONDS", "value": 500 }
          },
          "ttlMillis": 300000
        }
      },
      "pauses": { "after": 60 }
    }
  ],
  "rollbacks": [
    {
      "type": "action",
      "name": "heal-payments",
      "provider": {
        "type": "http",
        "url": "http://mock-server:1080/mockserver/serviceChaos",
        "method": "PUT",
        "headers": { "Content-Type": "application/json" },
        "arguments": { "host": "payments.svc", "remove": true }
      }
    }
  ]
}
```

## AWS Fault Injection Service

[AWS FIS](https://docs.aws.amazon.com/fis/) has no action that sends an HTTP request, so run the call as an SSM
`AWS-RunShellScript` command on an instance that can reach mock-server. A stop condition or the end of the action's
`duration` does not undo a command that has already run: the time to live does. Make the two the same length, here
five minutes (`PT5M`, `300000`):

```json
{
  "description": "Break payments.svc through mock-server for 5 minutes",
  "actions": {
    "break-payments": {
      "actionId": "aws:ssm:send-command",
      "parameters": {
        "documentArn": "arn:aws:ssm:us-east-2::document/AWS-RunShellScript",
        "duration": "PT5M",
        "documentParameters": "{\"commands\":[\"curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\\\"host\\\":\\\"payments.svc\\\",\\\"chaos\\\":{\\\"errorStatus\\\":503,\\\"errorProbability\\\":0.3},\\\"ttlMillis\\\":300000}'\"]}"
      },
      "targets": { "Instances": "chaos-runner" }
    }
  },
  "targets": {
    "chaos-runner": {
      "resourceType": "aws:ec2:instance",
      "resourceTags": { "Role": "chaos-runner" },
      "selectionMode": "ALL"
    }
  },
  "stopConditions": [
    { "source": "aws:cloudwatch:alarm", "value": "arn:aws:cloudwatch:us-east-2:111122223333:alarm:checkout-errors" }
  ],
  "roleArn": "arn:aws:iam::111122223333:role/fis-chaos-runner"
}
```

## Azure Chaos Studio

[Azure Chaos Studio](https://learn.microsoft.com/azure/chaos-studio/) has no fault that sends an HTTP request either.
Make the call from a step around the experiment: an Azure Automation runbook, a Logic App, or a pipeline task. The
time to live covers a runbook or pipeline that never reaches its clean-up.

An Azure Automation PowerShell runbook:

```powershell
Invoke-RestMethod -Method Put `
  -Uri "http://mock-server:1080/mockserver/serviceChaos" `
  -ContentType "application/json" `
  -Body '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
```

A pipeline step, in Azure Pipelines or GitHub Actions:

```yaml
- script: |
    curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos \
      -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
  displayName: Break payments.svc for 5 minutes
```

## LitmusChaos

In [LitmusChaos](https://litmuschaos.io), probes can run the whole experiment: a `cmdProbe` in `SOT` mode (start of
test) injects, an `httpProbe` in `Continuous` mode checks, and a `cmdProbe` in `EOT` mode (end of test) reverts. The
time to live covers an experiment pod evicted before its `EOT` probe:

```yaml
probe:
  - name: break-payments
    type: cmdProbe
    mode: SOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"chaos\":{\"errorStatus\":503,\"errorProbability\":0.3},\"ttlMillis\":300000}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
  - name: checkout-health
    type: httpProbe
    mode: Continuous
    httpProbe/inputs:
      url: "http://checkout:8080/health"
      method:
        get:
          criteria: "=="
          responseCode: "200"
    runProperties:
      probeTimeout: 5s
      interval: 5s
  - name: heal-payments
    type: cmdProbe
    mode: EOT
    cmdProbe/inputs:
      command: "curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos -d '{\"host\":\"payments.svc\",\"remove\":true}'"
      source:
        image: "curlimages/curl:8.11.1"
      comparator:
        type: "int"
        criteria: "=="
        value: "0"
```

## From a pipeline, cron or load test

Because one call injects a fault that heals itself, no chaos platform is needed: a cron job, a CI pipeline, a k6
`setup()`, an AWS Step Functions state or a load-test harness can run a game day. This one fails half the payments for
ten minutes, each a second late:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{
  "host": "payments.svc",
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.5,
    "latency": { "timeUnit": "MILLISECONDS", "value": 1000 }
  },
  "ttlMillis": 600000
}'
```

## See what is active

`GET /mockserver/serviceChaos` lists every host with a profile, and how long each has left:

```bash
curl -s http://localhost:1080/mockserver/serviceChaos
```

```text
{
  "services" : {
    "payments.svc" : {
      "errorProbability" : 0.5,
      "errorStatus" : 503,
      "latency" : {
        "timeUnit" : "MILLISECONDS",
        "value" : 1000
      }
    }
  },
  "ttlRemainingMillis" : {
    "payments.svc" : 599955
  }
}
```

With `metricsEnabled=true`, the gauge `mock_server_active_service_chaos` counts the active profiles by the fault they
inject, its label `fault_type` one of `error`, `latency`, `drop`, `slow`, `truncate`, `malformed`, `quota` and
`graphql`. A profile with both an error and a latency counts in two series. Every series returns to 0 as profiles are
removed or expire, so `sum(mock_server_active_service_chaos) > 0` makes an alert for an experiment that is still
running. The [dashboard](dashboard.md)'s Chaos tab shows the same profiles, and registers and removes them by hand.

Clean up after the last example:

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## Reference

`PUT /mockserver/serviceChaos` takes one of:

| Body | Effect | Answer |
| --- | --- | --- |
| `{ "host": "…", "chaos": { … }, "ttlMillis": n }` | registers the profile for the host, replacing any it had; `ttlMillis` is optional | `{ "status": "registered", "host": "…", "ttlMillis": n }` |
| `{ "host": "…", "remove": true }` | removes the host's profile | `{ "status": "removed", "host": "…" }` |
| `{ "clear": true }` | removes every profile | `{ "status": "cleared" }` |

`GET /mockserver/serviceChaos` answers `services`, each host's profile, and `ttlRemainingMillis`, each host's time to
live left. A reset of the server (`PUT /mockserver/reset`) removes every profile. The fields of a profile, and how
service-scoped chaos applies to requests, are on [Chaos testing](chaos-testing.md).
