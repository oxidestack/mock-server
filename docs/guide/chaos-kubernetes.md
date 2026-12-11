# Chaos proxy in Kubernetes

<!-- languages:begin -->
**English** · [Русский](../i18n/ru/guide/chaos-kubernetes.md) · [中文](../i18n/zh/guide/chaos-kubernetes.md) · [Español](../i18n/es/guide/chaos-kubernetes.md)
<!-- languages:end -->

To see how a service copes when a dependency fails, put mock-server between the two in the cluster: it forwards each
request to the real dependency and, for the requests you choose, answers with an error, adds latency or fails a run of
calls instead. Nothing is mocked; the traffic is real. This page shows three places to put it, a Service in front of
the dependency, a proxy for outgoing calls, and a sidecar, and how to set the faults. The faults themselves are on
[Chaos testing](chaos-testing.md).

The examples follow an order service in the cluster that calls an internal `payment-service`, an internal
`inventory-service`, and the external `api.stripe.com`.

```mermaid
flowchart LR
    accTitle: mock-server in the request path forwards to the real dependency and injects faults into chosen requests
    O[order-service] -->|POST /payments/charge| M[mock-server]
    M -->|forward| P[payment-service]
    P -->|200| M
    M -->|30% become 503, all 200 ms later| O
```

## How it works

1. **Deploy mock-server** in the cluster: as a Deployment with a Service, as a container in the application's pod, or
   with this project's Helm chart ([Kubernetes](kubernetes.md)).
2. **Route the application's traffic through it**: point the application at a mock-server Service, set its
   `HTTP_PROXY` and `HTTPS_PROXY`, or give a sidecar a fixed upstream with `proxyRemoteHost` and `proxyRemotePort`.
3. **Create forward expectations with a chaos profile.** mock-server forwards the requests they match to the real
   service and applies the profile to what comes back.
4. **Everything else passes through.** A request that matches no expectation is forwarded to the host it names,
   unchanged, as long as `attemptToProxyIfNoMatchingExpectation` is `true`, its default. With `false`, it gets `404`.

mock-server works on HTTP requests. When the application cannot be pointed at it at all, the traffic can be redirected
to it instead ([Transparent proxy](transparent-proxy.md)); the expectations stay the same.

An expectation's `chaos` applies to its forwarding actions: `httpForward`, a forward template, a forward class
callback, `httpOverrideForwardedRequest`, and a forward with validation. It does not apply to a forward object callback
or to requests that match nothing. The same profile on an `httpResponse` breaks a mocked answer instead.

## In front of a dependency

Run mock-server as its own Deployment with a Service, and have the application call that Service where it called the
dependency.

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

Then tell it where the real service is and what to break: forward every payment request, answer 30% of them with
`503`, and delay all of them by 200 ms.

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

The order service now calls `payment-service-chaos:8080`; when the test is over, point it back at
`payment-service:8080`.

### More than one replica

Expectations and service profiles live in the pod that received them. With one replica, that is the only pod. To run
several replicas behind the Service, run them as a cluster with replicated state
([Centralised deployment](centralised-deployment.md)): expectations and host profiles registered on any replica then
apply on all of them.

## A proxy for outgoing calls

To break an external API without touching any host name, make mock-server the application's HTTP proxy. Keep the
cluster's own traffic away from it with `NO_PROXY`:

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

Then rate-limit half the calls to Stripe: they get `429 Too Many Requests` with `Retry-After: 30`, and the rest reach
Stripe. Calls to every other host pass through untouched. HTTPS needs the application to
[trust mock-server's certificate authority](#https).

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

An injected error carries a JSON body that says it was injected:

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 30
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

## A sidecar in the application's pod

A mock-server container in the application's own pod needs no Deployment of its own. Give it the real service as its
fixed upstream, with `MOCKSERVER_PROXY_REMOTE_HOST` and `MOCKSERVER_PROXY_REMOTE_PORT`, and point the application at
`localhost:1080`. Every request that no expectation matches then goes to that upstream:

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

Then break one path on a schedule. This profile lets the first 3 stock checks through, fails the next 5 with `500`,
and lets every one after them through again, which shows whether the order service's retries and circuit breaker
open and close as intended:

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

Eight stock checks in a row then get `200 200 200 500 500 500 500 500`, and the ninth `200`.

## With the Helm chart

This project's chart deploys mock-server as its own Deployment and Service, which is the first pattern.
`app.proxyRemoteHost` and `app.proxyRemotePort` set its fixed upstream, and `app.config.properties` takes further
settings as the text of a `mockserver.properties` file:

```sh
helm upgrade --install inventory-chaos oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set app.proxyRemoteHost=inventory-service.production.svc.cluster.local \
  --set-string app.proxyRemotePort=8080 \
  --set service.type=ClusterIP
```

Then create the forward expectations with a client, `curl` or the [dashboard](dashboard.md). The chart has no sidecar:
for the third pattern, add the container to the application's Deployment as shown.

## HTTPS

mock-server answers HTTPS with certificates it makes for each host, signed by its certificate authority, so the
application must trust that authority or its TLS handshakes fail. Three ways to have one:

- **The built-in authority**, by default. Fetch its certificate from the server, and add it to the application's trust
  store:

  ```bash
  curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
  ```

- **One the server generates at start**, unique to it: set
  `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=true` and
  `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=/certs`, and share `/certs` between the mock-server
  container and the application's as a volume. The chart's `app.dynamicCertificateDir.enabled=true` mounts a writable
  directory for it.
- **Your own**, with `certificateAuthorityCertificate` and `certificateAuthorityPrivateKey`.

A JVM trusts it once it is in the JVM's trust store:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem -cacerts -storepass changeit -noprompt
```

Other runtimes read a file named by `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE` (Python's `requests`) or
`NODE_EXTRA_CA_CERTS` (Node.js). [HTTPS and TLS](tls.md) has the rest, mutual TLS included.

mock-server breaks HTTP requests and responses, and TCP connections with [TCP-layer chaos](chaos-testing.md); it does
not change packets of other protocols.

## Only the requests you choose

Faults reach only the requests an expectation with a chaos profile matches. Choose them by host, path, method or
header as with any expectation: latency on `/api/search` and nothing on `/api/orders`, errors for one tenant's header
and none for the others. Everything else is answered by other expectations or forwarded unchanged.

To break every forward to a host at once, without a `chaos` on each expectation, register a profile for the host with
`PUT /mockserver/serviceChaos` ([Chaos orchestrators](chaos-orchestrators.md)).

## Where to go next

| To | Read |
| --- | --- |
| choose and combine faults: errors, latency, drops, slow bodies, quotas, outages | [Chaos testing](chaos-testing.md) |
| run an experiment from Chaos Toolkit, AWS FIS, Azure Chaos Studio or LitmusChaos | [Chaos orchestrators](chaos-orchestrators.md) |
| redirect traffic to mock-server without changing the application | [Transparent proxy](transparent-proxy.md) |
| measure each request's timing through the same proxy | [Network latency](network-latency.md) |
| put mock-server in front of one service to debug it | [Isolating a single service](isolating-single-service.md) |
