# 混沌编排器

<!-- languages:begin -->
[English](../../../guide/chaos-orchestrators.md) · [Русский](../../ru/guide/chaos-orchestrators.md) · **中文** · [Español](../../es/guide/chaos-orchestrators.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-orchestrators.md: 4271090cccb0 -->

混沌实验会故意破坏一个依赖，并检查你的应用能否应对。当 mock-server 位于通往该依赖的路径上（[Kubernetes 中的混沌代理](../../../guide/chaos-kubernetes.md)）时，
一次 HTTP 调用即可破坏它，另一次调用即可恢复它，因此任何能发送 HTTP 请求或运行 shell 步骤的工具都可以执行实验：Chaos Toolkit、AWS Fault
Injection Service、Azure Chaos Studio、LitmusChaos、CI 流水线或 cron 作业。时间线由工具掌控，故障由 mock-server 施加。

本页的示例破坏 `payments.svc`，即结账应用通过 mock-server 调用的支付服务，并检查结账是否保持正常。

当转发期望自身没有 `chaos` 时，主机的混沌配置会作用于该期望转发到这个主机的请求（按 `Host` 请求头识别）。没有任何期望匹配、直接透传的请求不受影响。
因此 mock-server 持有一个把支付调用转发到真实服务的期望：

```json expectation
{
  "httpRequest": { "headers": { "Host": ["payments.svc"] } },
  "httpForward": { "host": "payments.svc", "port": 80, "scheme": "HTTP" }
}
```

```mermaid
sequenceDiagram
    accTitle: 编排器注入故障、探测应用并撤销故障
    participant O as 编排器
    participant M as mock-server
    participant A as 结账应用
    O->>M: PUT /mockserver/serviceChaos (payments.svc, ttlMillis)
    M-->>O: 200 registered
    O->>A: 稳态探测
    A->>M: POST payments.svc/charges
    M-->>A: 30% 的请求返回 503，延迟 500 毫秒
    A-->>O: 仍为 200
    O->>M: PUT /mockserver/serviceChaos (remove)
    M-->>O: 200 removed
```

## 注入、检查、撤销

每个实验都是针对 `PUT /mockserver/serviceChaos` 的同样三步。

**注入。** 为依赖的主机注册一个带存活时间的混沌配置。下面这个配置让对 `payments.svc` 的 30% 请求返回 `503`，并延迟 500 毫秒，最长持续五分钟：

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

**检查。** 编排器对应用运行稳态探测：在支付失败期间，结账是否仍能通过重试、降级或熔断器给出响应？

**撤销。** 删除该配置：

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "host": "payments.svc", "remove": true }'
```

用 `{ "clear": true }` 代替 `host` 和 `remove`，会删除所有主机的配置。

### 始终设置存活时间

编排器会崩溃、超时、被取消，也会跳过回滚。有了 `ttlMillis`，自注册起经过这么多毫秒后，mock-server 会自行删除该配置，因此失败的实验不会让依赖一直处于损坏状态。
把它设为实验计划的时长，或略长一些。下面所有方案都设置了它。

### 一次调用管整个集群

当 mock-server 以状态复制的集群方式运行（[集中式部署](../../../guide/centralised-deployment.md)）时，在任一节点注册的配置会在所有节点生效，删除它或其存活时间到期后，它会在所有节点消失。
编排器只需调用一个节点。

### 启用控制面认证时

当控制面要求凭据（[控制面认证](../../../guide/control-plane-auth.md)）时，`/mockserver/serviceChaos` 同样要求。发送你其他控制面调用所发送的凭据：客户端证书，或
`Authorization: Bearer <token>`。

## Chaos Toolkit

[Chaos Toolkit](https://chaostoolkit.org) 实验内置了这三步：`method` 注入，`steady-state-hypothesis` 检查，`rollbacks` 撤销。它内置的 `http`
提供者发出调用，`Content-Type: application/json` 请求头使它把 `arguments` 作为 JSON 请求体发送：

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

[AWS FIS](https://docs.aws.amazon.com/fis/) 没有发送 HTTP 请求的动作，因此请在能访问 mock-server 的实例上，以 SSM `AWS-RunShellScript`
命令的形式运行这次调用。停止条件或动作 `duration` 的结束都不会撤销已经执行的命令，撤销靠的是存活时间。让两者时长相同，这里是五分钟（`PT5M`、`300000`）：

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

[Azure Chaos Studio](https://learn.microsoft.com/azure/chaos-studio/) 同样没有发送 HTTP 请求的故障。请在实验外围的步骤中发出调用：Azure Automation
runbook、Logic App 或流水线任务。若 runbook 或流水线始终没有执行到清理步骤，存活时间会兜底。

Azure Automation 的 PowerShell runbook：

```powershell
Invoke-RestMethod -Method Put `
  -Uri "http://mock-server:1080/mockserver/serviceChaos" `
  -ContentType "application/json" `
  -Body '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
```

Azure Pipelines 或 GitHub Actions 中的流水线步骤：

```yaml
- script: |
    curl -sf -X PUT http://mock-server:1080/mockserver/serviceChaos \
      -d '{"host":"payments.svc","chaos":{"errorStatus":503,"errorProbability":0.3},"ttlMillis":300000}'
  displayName: Break payments.svc for 5 minutes
```

## LitmusChaos

在 [LitmusChaos](https://litmuschaos.io) 中，探针可以运行整个实验：`SOT` 模式（测试开始）的 `cmdProbe` 负责注入，`Continuous` 模式的
`httpProbe` 负责检查，`EOT` 模式（测试结束）的 `cmdProbe` 负责撤销。若实验 Pod 在其 `EOT` 探针运行前被驱逐，存活时间会兜底：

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

## 从流水线、cron 或负载测试发起

由于一次调用就能注入会自行恢复的故障，因此无需混沌平台：cron 作业、CI 流水线、k6 的 `setup()`、AWS Step Functions 状态或负载测试框架都可以进行一次演练（game
day）。下面这个例子让一半的支付失败十分钟，每个请求延迟一秒：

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

## 查看当前生效的配置

`GET /mockserver/serviceChaos` 列出每个带配置的主机，以及每个主机还剩多少时间：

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

启用 `metricsEnabled=true` 后，仪表（gauge）`mock_server_active_service_chaos` 按所注入的故障统计生效的配置，其标签 `fault_type` 取 `error`、`latency`、
`drop`、`slow`、`truncate`、`malformed`、`quota` 和 `graphql` 之一。同时含错误和延迟的配置会在两个序列中各计一次。随着配置被删除或到期，每个序列都会回到 0，因此
`sum(mock_server_active_service_chaos) > 0` 可以作为仍在运行的实验的告警。[仪表盘](../../../guide/dashboard.md)的 Chaos 标签页显示同样的配置，并可手动注册和删除。

在最后一个示例之后清理：

```bash
curl -sf -X PUT http://localhost:1080/mockserver/serviceChaos -d '{ "clear": true }'
```

## 参考

`PUT /mockserver/serviceChaos` 接受下列之一：

| 请求体 | 效果 | 响应 |
| --- | --- | --- |
| `{ "host": "…", "chaos": { … }, "ttlMillis": n }` | 为该主机注册配置，替换其原有配置；`ttlMillis` 可选 | `{ "status": "registered", "host": "…", "ttlMillis": n }` |
| `{ "host": "…", "remove": true }` | 删除该主机的配置 | `{ "status": "removed", "host": "…" }` |
| `{ "clear": true }` | 删除所有配置 | `{ "status": "cleared" }` |

`GET /mockserver/serviceChaos` 返回 `services`（各主机的配置）和 `ttlRemainingMillis`（各主机剩余的存活时间）。重置服务器（`PUT /mockserver/reset`）会删除所有配置。
配置的字段，以及服务级混沌如何作用于请求，见[混沌测试](chaos-testing.md)。
