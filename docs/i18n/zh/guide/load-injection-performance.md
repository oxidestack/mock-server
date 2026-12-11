# 负载注入性能

<!-- languages:begin -->
[English](../../../guide/load-injection-performance.md) · [Русский](../../ru/guide/load-injection-performance.md) · **中文** · [Español](../../es/guide/load-injection-performance.md)
<!-- languages:end -->
<!-- translation of docs/guide/load-injection-performance.md: 27ad0cd83ba6 -->

一个 mock-server 能用它的[负载场景](load-injection.md)发出多少负载，如何针对你自己的场景测量，以及如何通过并排运行多个实例发出更多负载。
项目尚未公布这方面的数字：[Benchmarks](https://oxidestack.github.io/mock-server/benchmarks/) 页面测量的是服务器应答请求的能力，而不是发出请求的能力。
本页给出方法。

<!-- example-env: MOCKSERVER_LOAD_GENERATION_ENABLED=true MOCKSERVER_METRICS_ENABLED=true -->

| 页面 | 回答的问题 |
| --- | --- |
| [性能](../../../guide/performance.md) | 一个实例作为模拟能**服务**多少流量？ |
| [负载注入](load-injection.md) | 如何从服务器**发出**负载？ |
| 负载注入性能（本页） | 服务器能**发出**多少负载，又如何扩展？ |

示例跟随一个团队：他们想知道库存服务在 `GET /inventory/42` 上每秒能承受多少请求，因此需要多少个注入器才能达到目标。

## 什么限制了单个实例

实例按场景发送请求，直到触及三个限制中最先到来的那个：

1. **它的安全上限。** 每个实例启动时上限都很低，以免一次负载运行使同时应答模拟流量的服务器过载：每次运行每秒 500 个请求、200 个在途请求，
   50 个虚拟用户，到达速率为每秒 5,000 次迭代。被上限拦下的迭代计为丢弃。
2. **它的 CPU。** 上限调高之后，实例自身构建和发送请求的工作决定了它的天花板。它与它所服务的其他一切共用工作线程，每个 CPU 一个。
3. **目标或网络。** 过了这一点，更高的到达速率不会发出更多请求：目标或两者之间的链路已经饱和，负载测试找到了它要找的东西。

随着你提高给定速率，实际达到的速率随之上升，直到实例的天花板，然后保持平稳。更重的请求会更早到达天花板：更大或带模板的请求体、一次迭代中的多个步骤、
捕获（captures）和数据源（feeders）、到目标的 TLS。目标处的真实延迟还会增加在途请求数（`在途请求数 ≈ 速率 × 延迟`），进而增加内存：据此设定在途请求上限。

## 测量你自己的场景

针对一个绝不会成为瓶颈的目标运行你的场景，读出一个实例发送了多少请求，并检查没有任何请求被拦下或失败。这里服务器以自身为目标，
因此整个运行可以在一台机器上完成：步骤若有 `socketAddress` 就发往它，否则发往其 `Host` 头中的主机和端口，再否则发往 `localhost` 的 80 端口；
所以这个步骤写明 `localhost:1080`。
先从步骤将要命中的期望开始：

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/inventory/42" },
  "httpResponse": { "statusCode": 200, "body": "{\"sku\": \"42\", \"inStock\": 3}" }
}'
```

然后注册一个场景，以每秒 20 次迭代的速率发送 `GET /inventory/42`，持续三秒，并启动它。
服务器必须带 `loadGenerationEnabled=true`（`MOCKSERVER_LOAD_GENERATION_ENABLED=true`）运行：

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

结束后，它的报告包含已发送的请求数、失败数、被丢弃的迭代数和持续时间：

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

实际达到的速率是 `requestsSent` 除以 `durationMillis`：这里是 3 秒内 58 个请求，约为该阶段要求的每秒 20 个。指标按场景、路由、状态类别和运行统计同样的请求：

```bash
curl -s http://localhost:1080/mockserver/metrics | grep '^mock_server_load_requests_total'
```

```text
mock_server_load_requests_total{method="GET",route="/inventory/{id}",run_id="89978e95-a24b-48a1-8fd5-ea96ed8a3613",scenario="inventory-calibration",status_class="2xx",step="0"} 58.0
```

一旦有请求被拦下或失败，就会出现 `mock_server_load_throttled_total` 和 `mock_server_load_errors_total`；干净的运行两者都没有。

要找到天花板，逐次运行提高阶段的 `rate`，并记录每次的结果：

| 给定速率（req/s） | 实际速率（req/s） | 注入器 CPU | 被限流 | 错误 |
| --- | --- | --- | --- | --- |
| | | | | |

只有当 `throttled` 和 `errors` 保持为零时，一次运行才算数：被限流的运行测量的是上限，而不是实例。两者为零时的最高实际速率，就是该场景在这台机器、这些核心上的天花板。

### 如何正确测量

上面的运行只是展示读数。要得到可据以规划容量的数字：

- **一个能吸收一切的独立目标**：一个运行在独立核心或独立机器上的 mock-server 实例，配一个应答 `200` 的期望，或者一条 Envoy `direct_response` 路由。
  它必须能承受远多于注入器所发的请求，这样平坦的曲线才是注入器的极限。
- **上限远高于速率**，如[调高上限](#调高上限)中所述。
- **固定并改变核心数**：用 `docker run --cpus 1` 运行注入器，然后是 2、4 和 8，每次记录天花板和所用核心数。
  这能告诉你是该给一个实例更多核心，还是运行更多实例。
- **与目标的计数交叉核对**：目标收到的请求数（目标是 mock-server 时为 `mock_server_requests_received_total`）必须等于注入器发送的请求数。
- **保持连接池温热**（`forwardConnectionPoolKeepAlive=true`，见下），速率较高时尤其如此。
- **与生产相同的部署方式**：独占一台主机的实例比与其他实例共用主机的实例发送得更多。

## 调高上限

这些上限是安全限制，在专用注入器上是特意设置的。前两个在请求发出时拦下请求；另两个限定场景可以要求什么，要求更多的场景在注册时即被拒绝：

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

| 环境变量 | 默认值 | 限制什么 |
| --- | --- | --- |
| `MOCKSERVER_LOAD_GENERATION_MAX_REQUESTS_PER_SECOND` | `500` | 一次运行每秒发送的请求数 |
| `MOCKSERVER_LOAD_GENERATION_MAX_IN_FLIGHT_REQUESTS` | `200` | 一次运行同时等待响应的请求数 |
| `MOCKSERVER_LOAD_GENERATION_MAX_RATE` | `5000` | `RATE` 阶段可以要求的到达速率，单位为每秒迭代数 |
| `MOCKSERVER_LOAD_GENERATION_MAX_VIRTUAL_USERS` | `50` | `VU` 阶段可以要求的虚拟用户数 |
| `MOCKSERVER_FORWARD_CONNECTION_POOL_KEEP_ALIVE` | `false` | 不是上限：见下 |

发往目标的请求会复用连接池中的连接，但默认每个目标只保留 8 个空闲连接，有数百个请求在途的运行会关闭其余连接并打开新的。
设置 `forwardConnectionPoolKeepAlive=true` 后，连接池最多保留 `forwardConnectionPoolMaxTotalPerKey`（2,000）个，
这样高速率的运行把时间花在发送而不是建立连接上。代价是有那么多连接对目标保持打开。[负载注入](load-injection.md)列出了所有负载属性。

## 用多个实例发出更多负载

一个实例只发送它自己的负载：实例之间互不协调。要发出超过单个实例能力的负载，就让 N 个实例对同一个目标运行同一个场景，同时启动它们，并在 Prometheus 中把它们的指标相加：

```mermaid
flowchart TD
    accTitle: 多个同时启动的注入器向同一目标发送负载，并由 Prometheus 抓取
    Y[你的脚本] -->|PUT /mockserver/loadScenario/start| I1[injector-0]
    Y -->|PUT /mockserver/loadScenario/start| I2[injector-1]
    Y -->|PUT /mockserver/loadScenario/start| I3[injector-2]
    I1 -->|GET /inventory/42| T[inventory.svc]
    I2 -->|GET /inventory/42| T
    I3 -->|GET /inventory/42| T
    P[Prometheus] -->|GET /mockserver/metrics| I1
    P --> I2
    P --> I3
```

这些实例互不共享任何东西，因此不需要集群。一起启动它们并把指标相加是你的部署要做的事：Docker Compose、Kubernetes Deployment 或 Job。

### 部署注入器

用 Docker Compose 时，用上面的环境定义一个 `injector` 服务并对其扩容：

```sh
docker compose up -d --scale injector=8
```

用项目的 Helm chart 时，设置副本数，并在 `app.extraEnv` 中给出环境变量（[Kubernetes](kubernetes.md)）：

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

### 同时启动它们

在每个实例上注册同一个场景，然后一次性全部启动。场景上的 `startDelayMillis` 会让每次运行的第一次迭代在启动后延后相同的时间，
以吸收循环到达最后一个实例所需的时间。带 `socketAddress` 的步骤发往该主机和端口，其 `Host` 头写服务名：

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

（这些主机属于某个集群，因此示例检查不会运行它。）

### 把指标相加

每次启动都有新的 `run_id`，因此各实例的序列在 Prometheus 中保持分开，把它们相加即得总数：

```text
# 所有注入器合计，每秒请求数
sum(rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# 每个注入器一个序列
sum by (run_id) (rate(mock_server_load_requests_total{scenario="inventory-peak"}[1m]))

# 应保持为 0：被上限拦下的注入器
sum(rate(mock_server_load_throttled_total{scenario="inventory-peak"}[1m]))
```

同时查看目标自己的指标：注入器的总数是发出的，目标的是它吸收的。[负载注入](load-injection.md)列出了所有负载指标和标签。

### 需要多少实例

一旦你测得了一个实例对你的场景（按你将要部署的方式部署）的速率 `R`：

```text
instances ≈ target rate / R
```

对于每秒 100,000 个请求、`R` 为 20,000 的情形，就是五个实例。把它们分布到足够多的机器上，使任何主机都不饱和，观察上面的总数，并增加实例直到它达到目标。
在 1、2、4 和 8 个实例上各运行一次扩容，并把总数与 N 倍的单实例速率比较：低于它的地方，说明某个共享资源（主机的核心、网络、目标）已满，更多实例应放到其他机器上。

## 下一步

| 想要 | 阅读 |
| --- | --- |
| 编写场景、阶段、步骤和阈值 | [负载注入](load-injection.md) |
| 了解服务器作为模拟能服务多少流量 | [性能](../../../guide/performance.md) |
| 把服务器作为负载均衡器后的集群运行 | [集中式部署](centralised-deployment.md) |
| 在目标承受负载时给它添加故障 | [混沌测试](chaos-testing.md) |
