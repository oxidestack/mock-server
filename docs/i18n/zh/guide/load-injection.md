# 负载注入

<!-- languages:begin -->
[English](../../../guide/load-injection.md) · [Русский](../../ru/guide/load-injection.md) · **中文** · [Español](../../es/guide/load-injection.md)
<!-- languages:end -->
<!-- translation of docs/guide/load-injection.md: 7694b9ccf566 -->

mock-server 不仅能应对负载，也能发送负载。**负载场景**指明要发送的请求，以及每秒使用多少虚拟用户或迭代来发送；服务器运行它、
测量每个响应，并告诉你延迟预算和错误预算是否守住。同一个服务器还可以模拟被测服务的依赖，并在负载运行期间向它们注入故障
（[混沌测试](chaos-testing.md)），因此整个测试由同一个控制面驱动。

| 页面 | 回答的问题 |
| --- | --- |
| [性能](../../../guide/performance.md) | 一个实例作为模拟服务能**承受**多大流量？ |
| 负载注入（本页） | 如何从服务器**发送**负载？ |
| [负载注入性能](../../../guide/load-injection-performance.md) | 服务器能**发送**多大负载，如何扩展？ |

本页的示例对[快速开始](../../../guide/getting-started.md)中的库存服务做负载测试：它的 `GET
/inventory/42` 返回商品 42 的库存。这里由 mock-server 兼任该服务，所以示例在一台机器上即可运行；
在真实测试中，步骤指向你自己的服务（[让步骤指向你的服务](#让步骤指向你的服务)）。

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true MOCKSERVER_SLO_TRACKING_ENABLED=true MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team -->

## 运行第一个负载测试

启动服务器并开启负载生成。注册场景始终允许；在 `loadGenerationEnabled` 为 `true` 之前，启动场景会返回
`403 Forbidden`：

```sh
docker run --rm -p 1080:1080 -e MOCKSERVER_LOAD_GENERATION_ENABLED=true quay.io/oxidestack/mock-server:9.2.1
```

给库存服务一个响应，让负载有目标可打：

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

然后注册场景、启动它并读取进度。这个场景在两秒内把虚拟用户从 1 增加到 5，再保持 5 个两秒，每个虚拟用户请求商品 42，
并在再次请求前等待 100 ms。`Host` 头把请求发往服务器自身：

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

注册返回 `{ "status": "loaded", "name": "inventory-smoke", "state": "LOADED" }`，启动返回
`"state": "RUNNING"`。运行一秒后，状态显示爬升正在进行：

```text
{
  "state": "RUNNING",
  "stageIndex": 0,
  "currentVus": 3,
  "requestsSent": 22,
  "failed": 0
}
```

四秒结束后，运行为 `COMPLETED`，其报告给出汇总：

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

请求在没有响应（连接被拒绝、超时、主机无法解析、目标被[转发检查](#让步骤指向你的服务)拒绝）或收到 `5xx` 时**失败**；
其他响应都算成功。若要检查更多内容，请添加[检查](#检查响应)。

## 场景如何运行

场景按名称保存在**注册表**中。注册只保存而不发送；启动才会运行；运行结束后会保留最后的状态，直到场景再次启动、被替换或被删除。

```mermaid
stateDiagram-v2
    accTitle: 负载场景的状态
    [*] --> LOADED: PUT /mockserver/loadScenario
    LOADED --> PENDING: 启动，带 startDelayMillis
    LOADED --> RUNNING: 启动
    PENDING --> RUNNING: 延迟已过
    RUNNING --> COMPLETED: 阶段结束、达到 maxRequests，或 feeder 耗尽
    RUNNING --> STOPPED: 停止，或带 abortOnFail 的阈值未通过
    PENDING --> STOPPED: 停止
    COMPLETED --> RUNNING: 再次启动
    STOPPED --> RUNNING: 再次启动
    COMPLETED --> [*]: DELETE
    STOPPED --> [*]: DELETE
```

场景包含**步骤**（要发送的请求）和**配置**（profile，即决定随时间对它们施加多大负载的阶段）。每个**虚拟用户**执行**迭代**：
每次迭代按顺序发送各个步骤（或通过[加权选择](#混合多个请求)只发送其中一个）。迭代中的每个步骤：

```mermaid
flowchart TD
    accTitle: 迭代中每个步骤的处理过程
    R[用迭代的变量渲染路径、请求头和请求体] --> C{在途请求数和每秒请求数上限是否允许？}
    C -->|否| D[计一次丢弃的迭代]
    C -->|是| S[发送到目标]
    S --> M[记录延迟、状态、字节数]
    M --> K[评估该步骤的检查]
    K --> P[执行其捕获]
    P --> T[等待 thinkTime，然后进入下一步]
```

## 何时使用负载场景

对已经使用 mock-server 的团队来说，负载场景只是多一个控制面调用：在同一个服务器上模拟依赖、发送负载、注入故障并评判结果。
如果测试需要超出模板的脚本能力、需要 mock-server 不发送的协议，或需要大规模协同的施压机群，则更适合 k6、Gatling 或
JMeter 这类专用负载工具。

| 需求 | 负载场景 | k6、Gatling、JMeter |
| --- | --- | --- |
| 在同一个控制面模拟依赖并发送负载 | 支持 | 旁边另备一个模拟服务器 |
| 负载运行时加入延迟、错误和中断 | 支持，同一服务器上的[混沌测试](chaos-testing.md) | 另备一个故障注入器 |
| 针对延迟和错误预算给出通过或失败的结论 | 支持：阈值、`verifySLO`、JUnit 报告 | 内置，或用脚本实现 |
| 压测器的指标与服务自身的指标并排查看 | 通过 Prometheus 和 OpenTelemetry 提供 `mock_server_load_*` | 需要自行搭建指标管道 |
| 多个压测器 | 一起启动多个实例（[负载注入性能](../../../guide/load-injection-performance.md)） | 集群模式，或同样的做法 |

## 让步骤指向你的服务

步骤的请求发往：

1. 它的 `socketAddress`（若有）：`{ "host": "inventory.svc", "port": 8080, "scheme": "HTTP" }`（TLS 用 `HTTPS`；
   端口默认为 80，`HTTPS` 为 443）；
2. 否则发往其 `Host` 头中的主机和端口。

两者都没有的步骤不会发送：它以 `connection` 错误失败。本页的示例设置 `"Host": ["localhost:1080"]` 来访问服务器；
对你自己的服务，请写明它：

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

请求经由服务器的转发客户端发出，因此它的设置同样生效：连接池（`forwardConnectionPoolKeepAlive`）、超时，以及 HTTPS 所信任的证书
（[配置](configuration.md)）。步骤发往服务器自身端口的请求与其他请求一样被接收：它可以匹配期望，并会被记录，因此
`verify`、`retrieve` 和[由录制的流量生成](#由录制的流量生成)都能看到它。

步骤的目标与转发一样会被检查。设置 `forwardProxyBlockPrivateNetworks=true`，或设置了
`forwardProxyAllowedHosts` / `forwardProxyDeniedHosts` 时，发往被它们拒绝的目标（回环、私有或链路本地地址、云元数据端点、
列表拒绝的主机）的步骤不会发送；经 [`forwardHttpProxy`](configuration.md) 发送的普通 HTTP 步骤，其 `Host` 头同样会被拒绝。
它以 `blocked` 错误失败，每次运行的第一次拒绝会以 WARN 级别记录在控制台：
`load scenario:<name> request blocked by SSRF policy:<reason>`。

## 塑造负载

### 阶段

配置是一组按顺序运行的 `stages`；运行时长等于各阶段时长之和。阶段属于以下之一：

- **`VU`，封闭模型。** 保持或爬升并发虚拟用户数，每个虚拟用户连续地执行迭代。请求速率取决于服务能承受多少：它回答的是
  *服务在 N 个客户端下表现如何？*
- **`RATE`，开放模型。** 保持或爬升到达速率，单位是每秒迭代数。无论服务响应多慢，迭代都按计划启动，需要多少虚拟用户就用多少，
  上限为该阶段的 `maxVus`。它回答的是*服务在每秒 R 个请求下表现如何？*，并能显示队列如何堆积、延迟长尾如何变长。
- **`PAUSE`。** 在其持续时间内不发送任何请求，让虚拟用户完成手头的工作；例如在尖峰和长时间稳定负载之间让服务恢复。

阶段保持一个值（`vus`、`rate`），或沿 `curve` 在两个值之间爬升（`startVus` 与 `endVus`，`startRate` 与 `endRate`）：
`LINEAR`（默认）、`QUADRATIC`（起初慢，随后变快）或 `EXPONENTIAL`（更陡，且从零开始也正确）。下面的配置先用 2 个虚拟用户预热，
暂停，再把到达速率从每秒 5 个爬升到 20 个，并保持：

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

当 `RATE` 阶段无法在 `maxVus`（默认 50，即虚拟用户上限）内启动其迭代时，不足部分以原因 `rate_limit` 计为被限流（throttled）。

### 命名形状

用 `shape` 代替 `stages`，可以用一个对象描述常见模式，并在场景注册时展开为阶段。`metric` 指明它驱动的对象：`VU` 或 `RATE`。

| `type` | 模式 | 字段 |
| --- | --- | --- |
| `SPIKE` | 从基线爬升到峰值，保持，回落，并可选地保持基线以观察恢复 | `baseline`、`peak`、`rampUpMillis`、`holdMillis`、`rampDownMillis`、`recoveryHoldMillis`、`curve` |
| `STAIRS` | 逐级保持，每级比上一级高 `step`，用来找出服务开始吃力的位置 | `start`、`step`、`steps`、`stepDurationMillis` |
| `RAMP_HOLD` | 从零爬升到目标，然后保持 | `target`、`rampMillis`、`holdMillis`、`curve` |

从每秒 2 个请求尖峰到 20 个再回落：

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

当配置同时有两者时，以 `stages` 为准。形状按其展开后的阶段数计入阶段上限，因此 25 级的 `STAIRS` 会被拒绝，返回 `400` 和
`'profile.shape' expands to 25 stages, which exceeds the maximum of 20`。无论上限是多少，任何形状展开都不会超过 10,000 个阶段。

### 节奏与思考时间

- 步骤上的 **`thinkTime`** 在该步骤之后、下一步骤之前等待，就像用户阅读页面：
  `{ "timeUnit": "MILLISECONDS", "value": 100 }`。等待不占用线程。
- 场景上的 **`pacing`** 设定虚拟用户启动迭代的频率，使快速的服务不会让它循环得比你预期的更快。它适用于 `VU` 阶段；
  `RATE` 阶段自己设定节奏。

| `pacing.mode` | `value` | 每个虚拟用户 |
| --- | --- | --- |
| `NONE`（默认） | — | 立即开始下一次迭代 |
| `CONSTANT_PACING` | 毫秒 | 至多每 `value` ms 开始一次迭代 |
| `CONSTANT_THROUGHPUT` | 每秒迭代数 | 每秒至多运行 `value` 次迭代（周期为 1000 / `value` ms） |

周期计入整个迭代，包括思考时间，并且只推迟下一次迭代的开始：超出周期的迭代之后，下一次立即开始。两个节奏为 500 ms 的虚拟用户
在两秒内大约发送八个请求：

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario -d '{
  "name": "inventory-paced",
  "pacing": { "mode": "CONSTANT_PACING", "value": 500 },
  "profile": { "stages": [ { "type": "VU", "vus": 2, "durationMillis": 2000 } ] },
  "steps": [ { "request": { "method": "GET", "path": "/inventory/42", "headers": { "Host": ["localhost:1080"] } } } ]
}'
```

### 启动、停止和限制运行

`start` 接受一个或多个名称；它们并行运行，各自从自己的 `startDelayMillis` 起算。带延迟的场景在延迟结束前为 `PENDING`：

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/start -d '{ "names": ["inventory-soak", "inventory-paced"] }'
```

`stop` 接受 `{ "name": … }`、`{ "names": [ … ] }`、`{ "all": true }` 或空请求体（停止全部）。被停止的场景保持已注册，状态为
`STOPPED`，可以再次启动：

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/stop -d '{ "all": true }'
```

- **预算。** `maxRequests` 在发送了这么多请求后结束运行，即使阶段尚未结束。
- **替换与删除。** 再次注册同名场景会替换其定义。`DELETE /mockserver/loadScenario/<name>` 删除一个场景，
  `DELETE /mockserver/loadScenario` 删除全部，并先停止正在运行的。
- **启动时。** `loadScenarioInitializationJsonPath` 指向一个包含场景数组的 JSON 文件，服务器启动时注册它们
  （`LOADED`，不运行）。无效的定义会被记录并跳过。

## 改变数据

### 模板变量

每个步骤的 `path`、`body` 和请求头的值在每次迭代时都作为模板渲染，因此每个请求可以携带不同的数据。`templateType` 为整个场景设定引擎：
`VELOCITY`（默认，`$iteration.index`）或 `MUSTACHE`（`{{iteration.index}}`）；`JAVASCRIPT` 会被拒绝并返回 `400`。没有模板的字段
原样发送。两种引擎见[响应模板](../../../guide/response-templates.md)。每次迭代提供：

| 变量 | Velocity | Mustache | 值 |
| --- | --- | --- | --- |
| `index` | `$iteration.index` | `{{iteration.index}}` | 迭代在所有虚拟用户中的序号，从 0 开始 |
| `vuId` | `$iteration.vuId` | `{{iteration.vuId}}` | 虚拟用户的序号，从 0 开始 |
| `vuIteration` | `$iteration.vuIteration` | `{{iteration.vuIteration}}` | 迭代在其虚拟用户内的序号，从 0 开始 |
| `elapsedMillis` | `$iteration.elapsedMillis` | `{{iteration.elapsedMillis}}` | 自运行开始的毫秒数 |
| `count` | `$iteration.count` | `{{iteration.count}}` | 到目前为止所有虚拟用户已发送的请求数 |
| `data` | `$iteration.data.sku` | `{{iteration.data.sku}}` | [数据源](#提供测试数据行)的行，按列取值 |
| `captured` | `$iteration.captured.token` | `{{iteration.captured.token}}` | 之前步骤[捕获](#把值从一个步骤传给下一个)的值 |

### 提供测试数据行

`feeder` 为每次迭代提供表中的一行，作为 `iteration.data`。行可以直接以 `rows`（对象数组）给出，也可以用 `data` 加上 `CSV` 或
`JSON` 的 `format` 给出，并在场景注册时解析；两者都有时以 `rows` 为准。由 `strategy` 选择行：

| `strategy` | 每次迭代的行 | 行用完时 |
| --- | --- | --- |
| `CIRCULAR`（默认） | 按迭代序号取下一行 | 从头再来 |
| `RANDOM` | 随机任取一行 | 永不用完 |
| `SEQUENTIAL` | 按顺序每行一次 | 运行完成 |

这个场景依次请求三个商品，每个一次，然后完成：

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

服务器收到了 `GET /inventory/42`、`/inventory/7` 和 `/inventory/13`，每个请求都在 `X-Warehouse` 中带着各自的仓库。

### 把值从一个步骤传给下一个

步骤的 `captures` 从其响应中取一个值，并以名称保存，供同一次迭代的后续步骤使用；下一次迭代和其他所有虚拟用户都不带它重新开始。
典型场景是返回令牌的登录：

| `source` | `expression` | 捕获 |
| --- | --- | --- |
| `BODY_JSONPATH` | JSONPath | 它在响应体中的结果；只有一个元素的列表取该元素 |
| `HEADER` | 请求头名称 | 该请求头的第一个值 |
| `BODY_REGEX` | 正则表达式 | 响应体中第一处匹配的第一个分组 |

捕获永远不会使运行失败：没有匹配时，变量取该捕获的 `defaultValue`，否则保持未设置。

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

库存请求带着登录返回的令牌到达：

```bash
curl -s -X PUT http://localhost:1080/mockserver/retrieve?type=REQUESTS \
  -d '{ "path": "/inventory/42", "headers": { "Authorization": ["Bearer .*"] } }' | jq -c '.[0].headers.Authorization'
```

```text
["Bearer t-8f2c"]
```

## 混合多个请求

默认情况下，一次迭代按顺序发送它的所有步骤（`stepSelection: SEQUENTIAL`），就像用户的一次旅程。使用 `stepSelection: WEIGHTED` 时，
一次迭代只发送一个步骤，按各步骤的 `weight`（缺省为 1；必须大于 0）成比例地随机选取。这样可以在一个场景中模拟混合流量，这里是 70% 的库存查询、
20% 的搜索和 10% 的预留：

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

一次迭代仍然取一行 feeder，pacing 为它的那一个步骤计时。捕获则没有可供传递的后续步骤。

## 检查响应

只统计错误的负载测试，即使服务返回 `200` 但响应体错误，也会通过。步骤的 `checks` 对每个响应断言一些内容，就像 k6 的 `check`：

| 字段 | 取值 | 含义 |
| --- | --- | --- |
| `source` | `STATUS`、`HEADER`（配合 `headerName`）、`BODY_JSONPATH`（配合 `jsonPath`） | 从响应中读取什么 |
| `comparator` | `EQUALS`、`NOT_EQUALS`、`CONTAINS`、`MATCHES`、`GT`、`LT`、`GTE`、`LTE` | 如何比较；`MATCHES` 是完全匹配的正则表达式；`GT`、`LT`、`GTE` 和 `LTE` 比较数字，任一侧不是数字时失败 |
| `value` | 文本 | 与什么比较 |

检查永远不会使其请求失败：它记一次通过或失败，体现在指标 `mock_server_load_checks`（`outcome` 为 `pass` 或 `fail`）、运行的
`checkResults` 以及阈值 `CHECK_FAILURE_RATE` 中。无法评估的检查（JSONPath 不适用、根本没有响应）计为失败。

这个场景检查每个响应的状态、内容类型，以及库存是否多于五件，并设有阈值：当失败的检查超过 1% 时，运行失败：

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

没有请求失败，但商品 42 的库存只有 3，所以有三分之一的检查失败，运行的结论是 `FAIL`：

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

## 判定运行成败

### 阈值

场景的 `thresholds` 在运行期间依据该次运行自己的测量值评判，并给它一个**结论**（verdict）：只要所有阈值都成立就是 `PASS`，一旦有一个不成立就是
`FAIL`。在第一个响应之前结论为 `null`，因此没有数据的运行不会失败。

| 字段 | 取值 |
| --- | --- |
| `metric` | `LATENCY_P50`、`LATENCY_P95`、`LATENCY_P99`、`LATENCY_P999`（毫秒）、`ERROR_RATE`（0 到 1）、`THROUGHPUT_RPS`（每秒请求数）、`CHECK_FAILURE_RATE`（0 到 1；没有检查运行时为 0） |
| `comparator` | `LESS_THAN`、`LESS_THAN_OR_EQUAL`、`GREATER_THAN`、`GREATER_THAN_OR_EQUAL` |
| `threshold` | 用于比较的数值 |

设置 `abortOnFail: true` 时，`FAIL` 会立即停止运行：它以 `STOPPED` 结束，并设置 `abortedByThreshold`。没有它的运行总会跑完各阶段并报告最终结论。
`abortGraceMillis` 在运行的最初若干毫秒内推迟中止，使嘈杂的开头不会终止运行；期间仍会报告结论。运行的 `thresholdResults` 给出每个阈值的观测值以及它是否成立。

### 在 CI 作业中

等待运行结束，然后读取其结论，或把报告取为 JUnit XML 供 CI 的测试报告使用。在测试代码中：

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

在 shell 中，轮询到运行结束，并把结论转换为退出状态：

```bash
until [ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .state)" != RUNNING ]; do sleep 1; done
[ "$(curl -s http://localhost:1080/mockserver/loadScenario/inventory-checked | jq -r .verdict)" != FAIL ] || echo "load test failed"
```

### 报告

`GET /mockserver/loadScenario/<name>/report` 在运行期间报告运行的当前情况，结束后报告其最终情况；对从未运行过的场景返回 `404`。

- **JSON**，默认格式：`scenario`、`runId`、`state`、`verdict`、`abortedByThreshold`；`timing`（`startedAtEpochMillis`、
  `endedAtEpochMillis`、`durationMillis`）；`counts`（`requestsSent`、`succeeded`、`failed`、`droppedIterations`、
  `errorRate`）；`latencyMillis`（`p50`、`p95`、`p99`、`p999`）；`thresholdResults` 和 `checkResults`。
- **JUnit XML**，使用 `?format=junit`：一个 `<testsuite name="load:<name>">`，其中计数和百分位数放在 `<properties>` 里，每个阈值和每个检查
  各有一个 `<testcase>`，不成立时带 `<failure>`；另有一个 `<testcase name="run completed">`，当运行以 `FAIL` 结论结束、被阈值停止，
  或因请求失败而停止时，它会失败。对于上面的运行：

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

### 运行期间的服务水平目标

设置 `sloTrackingEnabled=true` 后，负载步骤收到的每个响应也会作为 `PUT /mockserver/verifySLO` 的样本，归入 `FORWARD` 范围，按目标主机划分，
与服务器代理的流量一起。运行结束后，在恰好覆盖该次运行的窗口上断言你的目标，这样其他流量就不会被计入：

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

目标成立时，验证返回 `200` 和 `"result": "PASS"`；不成立时返回 `406` 和 `FAIL`。`upstreamHosts` 把它限定在你指名的主机上。
`verifySLO` 的完整说明见[混沌测试](chaos-testing.md)：它的窗口、度量和响应。

## 生成场景

有两个端点可以替你写场景，以 `LOADED` 状态注册，并返回它，供你在启动前阅读和编辑。两者都不发送任何请求，并且在负载生成关闭时也能使用。

### 由 OpenAPI 规范生成

`PUT /mockserver/loadScenario/generateFromOpenAPI` 为规范的每个操作生成一个步骤；对带请求体的操作，附带示例请求体及其 `Content-Type`，
与 [OpenAPI 与 WSDL](../../../guide/openapi.md) 据此生成期望的方式相同。

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `name` | 是 | 场景名称 |
| `specUrlOrPayload` | 是 | 规范，可以是内联的（JSON 或 YAML），也可以是 URL 或文件路径 |
| `target` | 否 | 用于每个步骤的 `{ host, port, scheme }`；否则取规范中第一个 `servers` 条目；再否则步骤只有路径 |
| `profile` | 否 | 配置；缺省为 5 个虚拟用户、30 秒 |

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

路径保留其参数：启动场景前请编辑它，或把它改成模板。缺少 `name` 或 `specUrlOrPayload` 的请求、无法解析或没有任何操作的规范，
或无效的场景，都会返回 `400`。

### 由录制的流量生成

`PUT /mockserver/loadScenario/generateFromRecording` 根据服务器已录制的请求生成场景，例如它代理的真实流量（[录制与回放](../../../guide/record-and-replay.md)）：
先录制，再把流量的形态作为负载回放。

| `mode` | 步骤 |
| --- | --- |
| `VERBATIM`（默认） | 每个录制的请求一个，按顺序，带有它自己的路径、请求头和请求体；`maxSteps` 保留前 N 个 |
| `TEMPLATIZED` | 每条路由一个（`/inventory/42` 和 `/inventory/7` 是同一条路由，`GET /inventory/{id}`），使用最多的在前，各自以其请求数作为 `weight`，并设置 `stepSelection: WEIGHTED`，使负载具有录制时的流量组成 |

其他字段有 `name`（必填）、`requestFilter`（请求匹配器：只取它匹配的请求）、`maxSteps`、`target`（用于每个步骤；否则每个请求保留自己的目标）和
`profile`（缺省为 5 个虚拟用户、30 秒）。在上面的运行之后，录制的库存请求生成一条带权重的路由：

```bash
curl -s -X PUT http://localhost:1080/mockserver/loadScenario/generateFromRecording -d '{
  "name": "replay-inventory",
  "mode": "TEMPLATIZED",
  "requestFilter": { "path": "/inventory/.*" }
}' | jq -c '[.scenario.steps[] | {name, weight}], .scenario.stepSelection'
```

缺少 `name`、未知的 `mode` 或无效的场景返回 `400`。当没有录制任何内容，或没有任何内容匹配过滤器时，返回 `409 Conflict`：请先录制一些流量。

## 观察运行

`GET /mockserver/loadScenario/<name>` 返回场景的定义、状态，以及当前或最近一次运行的状态；`GET /mockserver/loadScenario` 在 `scenarios` 中列出所有场景。状态如下：

| 字段 | 含义 |
| --- | --- |
| `state` | `LOADED`、`PENDING`、`RUNNING`、`COMPLETED` 或 `STOPPED` |
| `stageIndex`、`stageType`、`currentTarget` | 正在运行的阶段、它的类型，以及它当前瞄准的虚拟用户数或速率 |
| `currentVus` | 正在运行的虚拟用户数 |
| `requestsSent`、`succeeded`、`failed` | 到目前为止的请求 |
| `p50Millis`、`p95Millis`、`p99Millis`、`p999Millis` | 延迟百分位数 |
| `droppedIterations` | 已到期但因上限拦截而未发送的迭代 |
| `verdict`、`abortedByThreshold`、`thresholdResults`、`checkResults` | [成败判定](#判定运行成败) |
| `runId`、`startedAt`、`endedAt`、`elapsedMillis` | 运行信息 |

**延迟从迭代到期时算起**，而不是从请求发出时算起，因此等待在途名额或每秒请求数预算的时间也计入，就像真实客户端在队列中等待一样。
否则，在 `RATE` 阶段落后的生成器会报告过低的延迟，并掩盖队列。百分位数来自运行自己的直方图，不论是否开启指标都会保留。
`droppedIterations` 大于零表示场景没能维持它所要求的负载。

### 在仪表盘中

[仪表盘](dashboard.md)的 **Performance** 视图无需 JSON 即可完成以上所有操作。它需要 `loadGenerationEnabled=true`，在此之前会显示需要设置的开关。
它在注册表之上有两个标签页：

- **Run & monitor** 列出每个场景及其状态、已发送请求数、错误率和活跃虚拟用户数，并提供 Start、Stop、Edit 和 Remove。对每个正在运行的场景，
  它显示其阶段、已用时间、活跃虚拟用户数、已发送、成功和失败的请求数、错误率和 p95，以及一张图表，展示运行期间每秒请求数、虚拟用户数、
  在途请求数和 p50、p95、p99，数据来自 `mock_server_load_*` 指标（需要 `metricsEnabled=true`）。
- **Create / edit** 在表单中构建场景：模板类型、标签、`maxRequests`、阶段和步骤（方法、路径、目标、模板化的请求体和请求头、思考时间）。
  **Load** 注册场景；**Load & Run** 还会启动它。编辑已注册的场景会把它重新载入表单。

## 可观测性与指标

负载步骤发送的每个请求都会记入 `mock_server_load_*` 指标，服务器用导出其他指标的两种方式导出它们：

| 通道 | 开启方式 | 读取方式 |
| --- | --- | --- |
| Prometheus | `metricsEnabled=true` | `GET /mockserver/metrics`，指标关闭时返回 `404` |
| OpenTelemetry | `otelEndpoint`（收集器，`http://collector:4318`）和 `otelMetricsEnabled=true` | 每隔 `otelMetricsExportIntervalSeconds`（默认 60）推送到任意 OTLP 后端 |

把它们与服务自己的指标并排绘图，这样就能分辨延迟或错误的尖峰来自压测器还是服务。两个通道的配置见[可观测性](../../../guide/observability.md)。

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="30ad24cf-ea8b-4889-bd6b-0acb29f81dc0",scenario="inventory-smoke",status_class="2xx",step="0"} 155.0
```

| 指标 | 类型 | 度量 |
| --- | --- | --- |
| `mock_server_load_request_duration_seconds` | histogram | 每个请求的延迟，从它到期时算起 |
| `mock_server_load_requests` | counter | 已完成的请求 |
| `mock_server_load_request_bytes`、`mock_server_load_response_bytes` | counter | 发送和接收的请求体字节数 |
| `mock_server_load_iterations` | counter | 已完成的迭代（标签 `scenario`、`run_id`） |
| `mock_server_load_checks` | counter | 已评估的检查（标签 `scenario`、`run_id`、`step`、`outcome`） |
| `mock_server_load_throttled` | counter | 被上限拦下的请求；`reason` 为 `inflight_cap` 或 `rate_limit` |
| `mock_server_load_errors` | counter | 失败的请求；`kind` 为 `timeout`（未在时限内建立连接或收到响应）、`connection`（其他获取响应失败的情形）、`blocked`（转发检查拒绝的目标，未发送）、`http_5xx` 或 `render`（模板未能渲染） |
| `mock_server_load_active_vus` | gauge | 正在运行的虚拟用户 |
| `mock_server_load_inflight_requests` | gauge | 等待响应的请求 |

计数器在开始计数后才会出现，Prometheus 会给它加上 `_total`（`mock_server_load_errors_total`）。按请求的指标带有六个标签：

| 标签 | 值 |
| --- | --- |
| `scenario` | 场景的名称 |
| `run_id` | 场景每次启动的 UUID，使各次运行的时间序列互不混淆 |
| `step` | 步骤的 `name`，否则为从 0 开始的序号 |
| `route` | 步骤的 `name`，否则为其路径，其中的数字和 UUID 写作 `{id}`（`/inventory/{id}`） |
| `method` | 请求的方法 |
| `status_class` | `2xx`、`3xx`、`4xx`、`5xx`，没有响应时为 `unknown` |

### 自定义标签

场景和步骤上的 `labels`（对该步骤，步骤上的优先）可以添加你自己的维度，例如团队或环境。Prometheus 在指标首次注册时就固定了它的标签，
所以只显示启动时在 `loadGenerationMetricLabels` 中列出的标签名（`MOCKSERVER_LOAD_GENERATION_METRIC_LABELS=team`）；OpenTelemetry 会把每个标签作为属性接收：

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

当步骤的请求带有有效的 W3C `traceparent` 头（固定的或模板化的）时，延迟直方图会把它的 trace id 保存为 exemplar，这样 Grafana 中的延迟尖峰就能链接到其中某个请求的链路。

### 查询

```text
# p95 latency of each run
histogram_quantile(0.95, sum by (le, scenario, run_id) (rate(mock_server_load_request_duration_seconds_bucket[1m])))

# failed requests a second, by kind
sum by (kind) (rate(mock_server_load_errors_total[1m]))

# is a cap holding the scenario back?
sum by (reason) (rate(mock_server_load_throttled_total[1m]))
```

### 事件日志

`loadGenerationSuppressEventLog`（默认为 `true`）会被读取和报告，但没有任何效果：场景发送的请求不会成为发送方服务器事件日志中的条目，
而发往服务器自身端口的请求与其他请求一样被接收并记录。

## 安全上限

负载生成是有界的，使场景不会压垮发送它的服务器及其机器。请求超过上限的场景会被拒绝，返回 `400` 和指明该上限的消息；发送方面的上限会拦下请求，
并将其计为丢弃和被限流。请有意识地提高上限，并且只在不做其他事情的实例上提高（[负载注入性能](../../../guide/load-injection-performance.md)）。

| 上限 | 属性 | 默认值 | 生效时机 |
| --- | --- | --- | --- |
| 是否允许启动运行 | `loadGenerationEnabled` | `false` | `start` 返回 `403` |
| 同时运行的场景数（`PENDING` 和 `RUNNING`） | `loadGenerationMaxConcurrentScenarios` | 10 | `start` 返回 `400` |
| 虚拟用户数 | `loadGenerationMaxVirtualUsers` | 50 | 注册时；也是 `RATE` 阶段 `maxVus` 的默认值 |
| `RATE` 阶段的到达速率 | `loadGenerationMaxRate` | 每秒 5000 | 注册时 |
| 阶段数 | `loadGenerationMaxStages` | 20 | 注册时 |
| 步骤数 | `loadGenerationMaxSteps` | 50 | 注册时 |
| 各阶段总时长 | `loadGenerationMaxDurationMillis` | 3,600,000（一小时） | 注册时 |
| 在途请求数，每次运行 | `loadGenerationMaxInFlightRequests` | 200 | 发送时：被限流，`inflight_cap` |
| 每秒请求数，每次运行 | `loadGenerationMaxRequestsPerSecond` | 500 | 发送时：被限流，`rate_limit` |

## 参考

### 端点

每个端点都属于控制面，在开启[控制面认证](control-plane-auth.md)时需要提供其凭据。

| 方法和路径 | 作用 | 响应 |
| --- | --- | --- |
| `PUT /mockserver/loadScenario` | 注册场景，或替换同名场景 | `200` `{ status: "loaded", name, state }`；无效时 `400` |
| `GET /mockserver/loadScenario` | 列出所有场景及其状态 | `200` `{ scenarios: [ … ] }` |
| `GET /mockserver/loadScenario/<name>` | 一个场景：定义、状态 | `200`；未注册时 `404` |
| `GET /mockserver/loadScenario/<name>/report` | 运行报告；`?format=junit` 取 JUnit XML | `200`；从未运行时 `404` |
| `PUT /mockserver/loadScenario/start` | 启动 `{ name }` 或 `{ names: [ … ] }` | `200`，附各名称的状态；负载生成关闭时 `403`；名称未知时 `404`；超过并发上限时 `400` |
| `PUT /mockserver/loadScenario/stop` | 停止 `{ name }`、`{ names }`、`{ all: true }`，无请求体则停止全部 | `200`，附各名称的状态 |
| `DELETE /mockserver/loadScenario/<name>` | 停止并移除一个场景 | `200` |
| `DELETE /mockserver/loadScenario` | 停止并移除所有场景 | `200` |
| `PUT /mockserver/loadScenario/generateFromOpenAPI` | [生成](#由-openapi-规范生成)并注册场景 | `200`，附场景；`400` |
| `PUT /mockserver/loadScenario/generateFromRecording` | [生成](#由录制的流量生成)并注册场景 | `200`，附场景；`400`；没有录制内容时 `409` |

### 场景

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `name` | 是 | 注册表的键；出现在状态、指标和日志中 |
| `steps` | 是 | [步骤](#步骤)，至多 `loadGenerationMaxSteps` 个 |
| `profile` | 是 | `stages`，或一个 [`shape`](#命名形状) |
| `startDelayMillis` | 否 | `start` 之后、第一次迭代之前的等待（期间为 `PENDING`）；默认 0 |
| `templateType` | 否 | 对每个步骤使用 `VELOCITY`（默认）或 `MUSTACHE` |
| `maxRequests` | 否 | 发送这么多请求后结束运行 |
| `labels` | 否 | [你自己的指标标签](#自定义标签) |
| `thresholds`、`abortOnFail`、`abortGraceMillis` | 否 | [成败判定](#阈值) |
| `pacing` | 否 | `{ mode, value }`：[节奏](#节奏与思考时间) |
| `feeder` | 否 | `{ rows }` 或 `{ data, format }`，配合 `strategy`：[测试数据行](#提供测试数据行) |
| `stepSelection` | 否 | `SEQUENTIAL`（默认）或 `WEIGHTED`：[混合多个请求](#混合多个请求) |

### 步骤

| 字段 | 含义 |
| --- | --- |
| `request` | 请求，与期望中相同；`path`、`body` 和请求头的值是模板；`socketAddress` 或 `Host` [决定它的目标](#让步骤指向你的服务) |
| `thinkTime` | `{ timeUnit, value }`：步骤之后的等待 |
| `name` | 步骤的名称，即它的 `step` 和 `route` 标签 |
| `labels` | 此步骤的指标标签，优先于场景的标签 |
| `captures` | `[{ name, source, expression, defaultValue }]`：[传递值](#把值从一个步骤传给下一个) |
| `checks` | `[{ source, headerName, jsonPath, comparator, value }]`：[检查响应](#检查响应) |
| `weight` | 在 `WEIGHTED` 下该步骤的份额；默认 1 |

### 阶段对象

| 字段 | 含义 |
| --- | --- |
| `type` | `VU`、`RATE` 或 `PAUSE` |
| `durationMillis` | 阶段的长度，大于 0 |
| `vus`；`startVus`、`endVus` | `VU`：保持或爬升 |
| `rate`；`startRate`、`endRate` | `RATE`：保持或爬升，单位为每秒迭代数 |
| `curve` | 爬升的形状：`LINEAR`、`QUADRATIC`、`EXPONENTIAL` |
| `maxVus` | `RATE`：运行其迭代的最多虚拟用户数；默认为 `loadGenerationMaxVirtualUsers` |

### 配置

每个属性在系统属性中是 `mockserver.<name>`，在环境变量中是 `MOCKSERVER_<NAME>`（`MOCKSERVER_LOAD_GENERATION_ENABLED`）；设置它们的所有方式见[配置](configuration.md)。
除[上限](#安全上限)之外：

| 属性 | 默认值 | 作用 |
| --- | --- | --- |
| `loadGenerationMetricLabels` | 空 | Prometheus 显示的 `labels` 标签名，逗号分隔；须在第一次运行前设置 |
| `loadScenarioInitializationJsonPath` | 空 | 启动时注册的场景 JSON 文件 |
| `loadGenerationSuppressEventLog` | `true` | [无效果](#事件日志) |
| `metricsEnabled`、`otelEndpoint`、`otelMetricsEnabled` | 关 | [指标](#可观测性与指标) |
| `sloTrackingEnabled` | `false` | 记录 [`verifySLO`](#运行期间的服务水平目标) 读取的样本 |
