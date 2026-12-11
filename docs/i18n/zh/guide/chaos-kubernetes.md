# Kubernetes 中的混沌代理

<!-- languages:begin -->
[English](../../../guide/chaos-kubernetes.md) · [Русский](../../ru/guide/chaos-kubernetes.md) · **中文** · [Español](../../es/guide/chaos-kubernetes.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-kubernetes.md: aceb2a1447d3 -->

要观察服务在依赖失败时如何应对，可以在集群中把 mock-server 放在两者之间：它把每个请求转发给真实的依赖，而对你选定的请求，则改为返回错误、增加延迟或让一连串调用失败。没有任何东西被模拟；流量是真实的。
本页展示三个放置位置：依赖前面的 Service、用于出站调用的代理，以及 sidecar，并说明如何设置故障。故障本身见[混沌测试](chaos-testing.md)。

示例以集群中的一个订单服务为背景，它调用内部的 `payment-service`、内部的 `inventory-service` 和外部的 `api.stripe.com`。

```mermaid
flowchart LR
    accTitle: 位于请求路径上的 mock-server 转发给真实依赖，并向选定的请求注入故障
    O[order-service] -->|POST /payments/charge| M[mock-server]
    M -->|转发| P[payment-service]
    P -->|200| M
    M -->|30% 变成 503，全部延迟 200 毫秒| O
```

## 工作原理

1. **在集群中部署 mock-server**：作为带 Service 的 Deployment，作为应用 Pod 中的一个容器，或使用本项目的 Helm chart（[Kubernetes](../../../guide/kubernetes.md)）。
2. **让应用的流量经过它**：让应用指向 mock-server 的 Service，设置应用的 `HTTP_PROXY` 和 `HTTPS_PROXY`，或者用 `proxyRemoteHost` 和 `proxyRemotePort` 给 sidecar 一个固定的上游。
3. **创建带混沌配置的转发期望。** mock-server 把它们所匹配的请求转发给真实服务，并把配置应用于返回的内容。
4. **其余一切直接通过。** 不匹配任何期望的请求，只要 `attemptToProxyIfNoMatchingExpectation` 为 `true`（默认值），就会原样转发给它所指明的主机。为 `false` 时，它得到 `404`。

mock-server 处理 HTTP 请求。如果完全无法让应用指向它，也可以把流量重定向到它（[透明代理](../../../guide/transparent-proxy.md)）；期望保持不变。

期望的 `chaos` 适用于它的转发动作：`httpForward`、转发模板、转发类回调、`httpOverrideForwardedRequest` 以及带验证的转发。它不适用于转发对象回调，也不适用于什么都不匹配的请求。
同样的配置用在 `httpResponse` 上，则会破坏被模拟的响应。

## 在依赖前面

把 mock-server 作为独立的 Deployment 连同 Service 运行，并让应用在原来调用依赖的地方调用这个 Service。

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment-chaos
spec:
  replicas: 1
  selector:
    matchLabels:
      app: payment-chaos
  template:
    metadata:
      labels:
        app: payment-chaos
    spec:
      containers:
        - name: mock-server
          image: quay.io/oxidestack/mock-server:9.2.1
          ports:
            - containerPort: 1080
---
apiVersion: v1
kind: Service
metadata:
  name: payment-service-chaos
spec:
  selector:
    app: payment-chaos
  ports:
    - port: 8080
      targetPort: 1080
```

然后告诉它真实服务在哪里，以及要破坏什么：转发每个支付请求，其中 30% 返回 `503`，并把全部请求延迟 200 毫秒。

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpRequest.request;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.Delay;
import org.mockserver.model.HttpForward;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(request().withPath("/payments/.*"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(0.3)
            .withLatency(Delay.milliseconds(200))
    )
    .forward(
        forward()
            .withHost("payment-service.production.svc.cluster.local")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: { path: '/payments/.*' },
  httpForward: {
    host: 'payment-service.production.svc.cluster.local',
    port: 8080,
    scheme: 'HTTP',
  },
  chaos: {
    errorStatus: 503,
    errorProbability: 0.3,
    latency: { timeUnit: 'MILLISECONDS', value: 200 },
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpForward, HttpChaosProfile, Delay

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(path="/payments/.*")
).with_chaos(
    HttpChaosProfile(
        error_status=503,
        error_probability=0.3,
        latency=Delay(time_unit="MILLISECONDS", value=200),
    )
).forward(
    HttpForward(
        host="payment-service.production.svc.cluster.local",
        port=8080,
        scheme="HTTP",
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/payments/.*" },
  "httpForward": {
    "host": "payment-service.production.svc.cluster.local",
    "port": 8080,
    "scheme": "HTTP"
  },
  "chaos": {
    "errorStatus": 503,
    "errorProbability": 0.3,
    "latency": { "timeUnit": "MILLISECONDS", "value": 200 }
  }
}'
```

<!-- /tabs -->

订单服务现在调用 `payment-service-chaos:8080`；测试结束后，请把它改回 `payment-service:8080`。

### 多于一个副本

期望和服务配置保存在接收到它们的那个 Pod 中。只有一个副本时，那就是唯一的 Pod。要在 Service 后面运行多个副本，请把它们作为带复制状态的集群运行（[集中式部署](centralised-deployment.md)）：
在任何一个副本上注册的期望和主机配置，随后会对所有副本生效。

## 用于出站调用的代理

要在不改动任何主机名的情况下破坏某个外部 API，可以把 mock-server 设为应用的 HTTP 代理。用 `NO_PROXY` 让集群自身的流量绕开它：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
spec:
  replicas: 1
  selector:
    matchLabels:
      app: order-service
  template:
    metadata:
      labels:
        app: order-service
    spec:
      containers:
        - name: order-service
          image: order-service:2.3.0
          env:
            - name: HTTP_PROXY
              value: "http://mock-server.chaos.svc.cluster.local:1080"
            - name: HTTPS_PROXY
              value: "http://mock-server.chaos.svc.cluster.local:1080"
            - name: NO_PROXY
              value: "localhost,127.0.0.1,.svc.cluster.local"
```

然后对发往 Stripe 的调用限流一半：它们得到带 `Retry-After: 30` 的 `429 Too Many Requests`，其余的到达 Stripe。发往其他所有主机的调用原样通过。HTTPS 需要应用
[信任 mock-server 的证书颁发机构](#https)。

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withHeader("Host", "api.stripe.com"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(429)
            .withErrorProbability(0.5)
            .withRetryAfter("30")
    )
    .forward(
        forward()
            .withHost("api.stripe.com")
            .withPort(443)
            .withScheme(HttpForward.Scheme.HTTPS)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { headers: { Host: ['api.stripe.com'] } },
  httpForward: { host: 'api.stripe.com', port: 443, scheme: 'HTTPS' },
  chaos: { errorStatus: 429, errorProbability: 0.5, retryAfter: '30' },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(headers={"Host": ["api.stripe.com"]})
).with_chaos(
    HttpChaosProfile(error_status=429, error_probability=0.5, retry_after="30")
).forward(
    HttpForward(host="api.stripe.com", port=443, scheme="HTTPS")
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "headers": { "Host": ["api.stripe.com"] } },
  "httpForward": { "host": "api.stripe.com", "port": 443, "scheme": "HTTPS" },
  "chaos": { "errorStatus": 429, "errorProbability": 0.5, "retryAfter": "30" }
}'
```

<!-- /tabs -->

注入的错误带有一个 JSON 响应体，说明它是被注入的：

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 30
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

## 应用 Pod 中的 sidecar

位于应用自己 Pod 中的 mock-server 容器不需要独立的 Deployment。通过 `MOCKSERVER_PROXY_REMOTE_HOST` 和 `MOCKSERVER_PROXY_REMOTE_PORT` 把真实服务设为它的固定上游，并让应用指向
`localhost:1080`。这样，凡是没有期望匹配的请求都会发往该上游：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
spec:
  replicas: 1
  selector:
    matchLabels:
      app: order-service
  template:
    metadata:
      labels:
        app: order-service
    spec:
      containers:
        - name: order-service
          image: order-service:2.3.0
          env:
            - name: INVENTORY_SERVICE_URL
              value: "http://localhost:1080"
        - name: mock-server
          image: quay.io/oxidestack/mock-server:9.2.1
          ports:
            - containerPort: 1080
          env:
            - name: MOCKSERVER_PROXY_REMOTE_HOST
              value: "inventory-service.production.svc.cluster.local"
            - name: MOCKSERVER_PROXY_REMOTE_PORT
              value: "8080"
```

然后按计划破坏某一条路径。这个配置放行前 3 次库存检查，让接下来的 5 次以 `500` 失败，之后的每一次再次放行，由此可以看出订单服务的重试和断路器是否按预期打开和关闭：

<!-- tabs -->

**Java**

```java
mockServer
    .when(request().withPath("/inventory/check"))
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(500)
            .withErrorProbability(1.0)
            .withSucceedFirst(3)
            .withFailRequestCount(5)
    )
    .forward(
        forward()
            .withHost("inventory-service.production.svc.cluster.local")
            .withPort(8080)
            .withScheme(HttpForward.Scheme.HTTP)
    );
```

**JavaScript**

```javascript
await mockServer.mockAnyResponse({
  httpRequest: { path: '/inventory/check' },
  httpForward: {
    host: 'inventory-service.production.svc.cluster.local',
    port: 8080,
    scheme: 'HTTP',
  },
  chaos: { errorStatus: 500, errorProbability: 1.0, succeedFirst: 3, failRequestCount: 5 },
});
```

**Python**

```python
mock_server.when(
    HttpRequest(path="/inventory/check")
).with_chaos(
    HttpChaosProfile(error_status=500, error_probability=1.0, succeed_first=3, fail_request_count=5)
).forward(
    HttpForward(host="inventory-service.production.svc.cluster.local", port=8080, scheme="HTTP")
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/inventory/check" },
  "httpForward": {
    "host": "inventory-service.production.svc.cluster.local",
    "port": 8080,
    "scheme": "HTTP"
  },
  "chaos": { "errorStatus": 500, "errorProbability": 1.0, "succeedFirst": 3, "failRequestCount": 5 }
}'
```

<!-- /tabs -->

这样，连续八次库存检查得到 `200 200 200 500 500 500 500 500`，第九次得到 `200`。

## 使用 Helm chart

本项目的 chart 把 mock-server 部署为独立的 Deployment 和 Service，也就是第一种模式。`app.proxyRemoteHost` 和 `app.proxyRemotePort` 设置它的固定上游，
`app.config.properties` 以 `mockserver.properties` 文件文本的形式接受更多设置：

```sh
helm upgrade --install inventory-chaos oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set app.proxyRemoteHost=inventory-service.production.svc.cluster.local \
  --set-string app.proxyRemotePort=8080 \
  --set service.type=ClusterIP
```

然后用客户端、`curl` 或[仪表盘](../../../guide/dashboard.md)创建转发期望。chart 没有 sidecar：对于第三种模式，请按上面所示把容器添加到应用的 Deployment 中。

## HTTPS

mock-server 以它为每个主机生成、并由它的证书颁发机构签名的证书来应答 HTTPS，因此应用必须信任该机构，否则 TLS 握手会失败。获得一个机构有三种方式：

- **内置的证书颁发机构**，默认如此。从服务器获取它的证书，并添加到应用的信任库中：

  ```bash
  curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
  ```

- **由服务器在启动时生成的机构**，为它所独有：设置
  `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=true` 和
  `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=/certs`，并把 `/certs` 作为卷在 mock-server 容器和应用容器之间共享。chart 的 `app.dynamicCertificateDir.enabled=true` 会为此挂载一个可写目录。
- **你自己的**，通过 `certificateAuthorityCertificate` 和 `certificateAuthorityPrivateKey`。

把它放进 JVM 的信任库后，JVM 就会信任它：

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem -cacerts -storepass changeit -noprompt
```

其他运行时读取由 `SSL_CERT_FILE`、`REQUESTS_CA_BUNDLE`（Python 的 `requests`）或 `NODE_EXTRA_CA_CERTS`（Node.js）指定的文件。其余内容，包括双向 TLS，见 [HTTPS 和 TLS](../../../guide/tls.md)。

mock-server 能破坏 HTTP 请求和响应，也能通过 [TCP 层混沌](chaos-testing.md)破坏 TCP 连接；它不会改动其他协议的数据包。

## 只针对你选定的请求

故障只会作用于被带混沌配置的期望所匹配的请求。可以像对任何期望一样，按主机、路径、方法或请求头来选择它们：对 `/api/search` 加延迟而 `/api/orders` 不受影响，对某一租户的请求头注入错误而其他租户没有。
其余一切由其他期望应答，或原样转发。

要一次性破坏发往某个主机的所有转发，而不必在每个期望上都写 `chaos`，可以用 `PUT /mockserver/serviceChaos` 为该主机注册一个配置（[混沌编排器](chaos-orchestrators.md)）。

## 接下来读什么

| 目的 | 阅读 |
| --- | --- |
| 选择并组合故障：错误、延迟、丢弃、慢响应体、配额、中断 | [混沌测试](chaos-testing.md) |
| 通过 Chaos Toolkit、AWS FIS、Azure Chaos Studio 或 LitmusChaos 运行实验 | [混沌编排器](chaos-orchestrators.md) |
| 不改动应用而把流量重定向到 mock-server | [透明代理](../../../guide/transparent-proxy.md) |
| 通过同一个代理测量每个请求的耗时 | [网络延迟](../../../guide/network-latency.md) |
| 把 mock-server 放在某个服务前面来调试它 | [隔离单个服务](../../../guide/isolating-single-service.md) |
