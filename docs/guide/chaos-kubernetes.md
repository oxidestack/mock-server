# Chaos proxy in Kubernetes

Deploying mock-server in a Kubernetes cluster as a chaos proxy — a reverse proxy, an egress proxy or a sidecar — so its
chaos profiles apply to real service-to-service and external API calls. The [API reference](api.md) lists the REST
endpoints its examples call.

mock-server can be deployed as a **chaos proxy** in Kubernetes to inject faults (errors, latency, stateful failures)
into real service-to-service calls and external API calls. Instead of mocking a dependency, you route traffic through
mock-server and let it forward requests to the real upstream while probabilistically injecting failures into the
responses.

This is useful for:

- Testing how your service handles an unreliable internal dependency (e.g. a payment service returning 503s)
- Simulating external API rate limiting (e.g. a third-party API returning 429 with `Retry-After`)
- Verifying timeout handling when an upstream becomes slow
- Testing circuit breakers, retries, and fallback behaviour under realistic conditions

This page builds on the [Chaos testing](chaos-testing.md) page, which covers the `chaos` profile fields in detail. Here we focus on
**deployment patterns in Kubernetes** that put mock-server in the request path so chaos profiles apply to real upstream
traffic.

**These patterns use explicit routing** — you point your application at mock-server by swapping a Kubernetes Service,
setting `HTTP_PROXY`, or configuring a sidecar's remote host. If you instead want mock-server to intercept outbound
traffic **transparently, with no application or routing changes** (and on any Linux host, not only Kubernetes), see
[Transparent proxy](transparent-proxy.md) — that page covers the *interception mechanism*, which you can combine with the chaos profiles
described here.

## How it works

1.  **Deploy mock-server** in your Kubernetes cluster (standalone Deployment, sidecar container, or with [its Helm
    chart](installation.md#kubernetes))
2.  **Route your application's traffic** through mock-server — using a Kubernetes Service, `HTTP_PROXY`/`HTTPS_PROXY`
    environment variables, or `proxyRemoteHost`/`proxyRemotePort` configuration
3.  **Create forward expectations with chaos profiles** — mock-server forwards matched requests to the real upstream and
    injects faults according to the chaos profile
4.  Unmatched requests pass through normally (when `attemptToProxyIfNoMatchingExpectation` is `true`, which is the
    default)

mock-server operates at the **HTTP layer (L7)**. Traffic can reach it either through explicit routing (a Kubernetes
Service, `HTTP_PROXY` / `HTTPS_PROXY` environment variables, or `proxyRemoteHost` / `proxyRemotePort`) or via
transparent interception — when `transparentProxyEnabled` is set, mock-server accepts traffic redirected to it by
iptables REDIRECT / TPROXY rules and uses the original destination (or the `Host` header) to choose the forwarding
target. See [Transparent proxy](transparent-proxy.md) for transparent-interception setup.

Chaos profiles apply to forward action types: `httpForward`, forward template, forward class callback, forward with
override (`httpOverrideForwardedRequest`), and forward with validation. They do **not** apply to forward object
callbacks or the unmatched proxy pass-through path. See the compatibility table on the [Chaos testing](chaos-testing.md) page.

## Pattern 1: reverse proxy in front of a dependency

Route a Kubernetes Service through mock-server so that calls to a dependency go via mock-server, which forwards them to
the real backend with chaos injection.

### Kubernetes manifests

Deploy mock-server as a standalone Deployment with a Service. Your application calls the mock-server Service instead of
the real dependency.

```yaml
---
# mock-server Deployment — acts as a reverse proxy for the payment service
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment-chaos-proxy
spec:
  replicas: 1
  selector:
    matchLabels:
      app: payment-chaos-proxy
  template:
    metadata:
      labels:
        app: payment-chaos-proxy
    spec:
      containers:
        - name: mockserver
          image: quay.io/oxidestack/mock-server:9.2.0-rc.1
          ports:
            - containerPort: 1080
          env:
            - name: MOCKSERVER_LOG_LEVEL
              value: "INFO"
---
# Service that your application calls instead of the real payment-service
apiVersion: v1
kind: Service
metadata:
  name: payment-service-chaos
spec:
  selector:
    app: payment-chaos-proxy
  ports:
    - port: 8080
      targetPort: 1080
```

### Forward expectation with chaos

Create an expectation that matches requests to the payment service and forwards them to the real backend, injecting 503
errors on 30% of requests with 200ms of added latency:

#### Forward expectation with chaos: code examples

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;
import org.mockserver.model.Delay;
import java.util.concurrent.TimeUnit;

new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/payments/.*")
    )
    .withChaos(
        httpChaosProfile()
            .withErrorStatus(503)
            .withErrorProbability(0.3)
            .withLatency(new Delay(TimeUnit.MILLISECONDS, 200))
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
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/payments/.*"
    },
    "httpForward": {
        "host": "payment-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 200
        }
    },
    "times": {
        "unlimited": true
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import Expectation, HttpRequest, HttpForward, HttpChaosProfile, Delay, Times

client = MockServerClient("localhost", 1080)
client.upsert(Expectation(
    http_request=HttpRequest(path="/payments/.*"),
    http_forward=HttpForward(
        host="payment-service.production.svc.cluster.local",
        port=8080,
        scheme="HTTP"
    ),
    chaos=HttpChaosProfile(
        error_status=503,
        error_probability=0.3,
        latency=Delay(time_unit="MILLISECONDS", value=200)
    ),
    times=Times(unlimited=True)
))
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.new(path: '/payments/.*')
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 503,
        error_probability: 0.3,
        latency: MockServer::Delay.new(time_unit: 'MILLISECONDS', value: 200)
    )
).forward(
    MockServer::HttpForward.new(
        host: 'payment-service.production.svc.cluster.local',
        port: 8080,
        scheme: 'HTTP'
    )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "httpRequest": {
        "path": "/payments/.*"
    },
    "httpForward": {
        "host": "payment-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 200
        }
    },
    "times": {
        "unlimited": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/payments/.*""
    },
    ""httpForward"": {
        ""host"": ""payment-service.production.svc.cluster.local"",
        ""port"": 8080,
        ""scheme"": ""HTTP""
    },
    ""chaos"": {
        ""errorStatus"": 503,
        ""errorProbability"": 0.3,
        ""latency"": {
            ""timeUnit"": ""MILLISECONDS"",
            ""value"": 200
        }
    },
    ""times"": {
        ""unlimited"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/payments/.*"
    },
    "httpForward": {
        "host": "payment-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 200
        }
    },
    "times": {
        "unlimited": true
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "httpRequest": {
        "path": "/payments/.*"
    },
    "httpForward": {
        "host": "payment-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 200
        }
    },
    "times": {
        "unlimited": true
    }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/payments/.*"
    },
    "httpForward": {
        "host": "payment-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 503,
        "errorProbability": 0.3,
        "latency": {
            "timeUnit": "MILLISECONDS",
            "value": 200
        }
    },
    "times": {
        "unlimited": true
    }
}'
```

<!-- /tabs -->

Your application connects to `payment-service-chaos:8080` instead of `payment-service:8080`. mock-server forwards every
request to the real `payment-service.production.svc.cluster.local:8080` and injects errors and latency according to the
chaos profile. When you are done testing, point your application back to the real service.

**Scaling beyond one replica:** the manifests above run a single replica, so the in-line expectation chaos and any `PUT
/mockserver/serviceChaos` registration apply to that one pod. If you scale the mock-server Deployment to multiple
replicas behind a Service, run the clustered HA variant ([Centralised deployment](centralised-deployment.md)) so that service-scoped HTTP, TCP and
gRPC chaos registrations **replicate across every replica** — otherwise a control-plane registration only affects the
single pod that received it. See [Chaos testing](chaos-testing.md#fleet-wide-chaos-in-a-clustered-deployment).

## Pattern 2: egress or forward proxy

Configure your application to use mock-server as its HTTP(S) proxy by setting `HTTP_PROXY` and `HTTPS_PROXY` environment
variables. This lets you inject chaos into calls to external APIs without changing hostnames or Services.

### Application Deployment with proxy env vars

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
spec:
  replicas: 1
  selector:
    matchLabels:
      app: my-app
  template:
    metadata:
      labels:
        app: my-app
    spec:
      containers:
        - name: app
          image: my-app:latest
          env:
            - name: HTTP_PROXY
              value: "http://mockserver.chaos.svc.cluster.local:1080"
            - name: HTTPS_PROXY
              value: "http://mockserver.chaos.svc.cluster.local:1080"
            - name: NO_PROXY
              value: "localhost,127.0.0.1,*.svc.cluster.local"
```

With these environment variables, your application's HTTP client sends outbound requests via mock-server. Use `NO_PROXY`
to exclude internal cluster traffic you do not want to route through mock-server.

### Forward expectation for an external API

Inject 429 rate-limit errors on 50% of requests to `api.stripe.com`:

#### Forward expectation with chaos: code examples

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;

new MockServerClient("localhost", 1080)
    .when(
        request()
            .withHeader("Host", "api.stripe.com")
    )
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
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "headers": {
            "Host": ["api.stripe.com"]
        }
    },
    "httpForward": {
        "host": "api.stripe.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 0.5,
        "retryAfter": "30"
    },
    "times": {
        "unlimited": true
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import Expectation, HttpRequest, HttpForward, HttpChaosProfile, KeyToMultiValue, Times

client = MockServerClient("localhost", 1080)
client.upsert(Expectation(
    http_request=HttpRequest(
        headers=[KeyToMultiValue(name="Host", values=["api.stripe.com"])]
    ),
    http_forward=HttpForward(
        host="api.stripe.com",
        port=443,
        scheme="HTTPS"
    ),
    chaos=HttpChaosProfile(
        error_status=429,
        error_probability=0.5,
        retry_after="30"
    ),
    times=Times(unlimited=True)
))
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.new(
        headers: [MockServer::KeyToMultiValue.new(name: 'Host', values: ['api.stripe.com'])]
    )
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 429,
        error_probability: 0.5,
        retry_after: '30'
    )
).forward(
    MockServer::HttpForward.new(
        host: 'api.stripe.com',
        port: 443,
        scheme: 'HTTPS'
    )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "httpRequest": {
        "headers": {
            "Host": ["api.stripe.com"]
        }
    },
    "httpForward": {
        "host": "api.stripe.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 0.5,
        "retryAfter": "30"
    },
    "times": {
        "unlimited": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""headers"": {
            ""Host"": [""api.stripe.com""]
        }
    },
    ""httpForward"": {
        ""host"": ""api.stripe.com"",
        ""port"": 443,
        ""scheme"": ""HTTPS""
    },
    ""chaos"": {
        ""errorStatus"": 429,
        ""errorProbability"": 0.5,
        ""retryAfter"": ""30""
    },
    ""times"": {
        ""unlimited"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "headers": {
            "Host": ["api.stripe.com"]
        }
    },
    "httpForward": {
        "host": "api.stripe.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 0.5,
        "retryAfter": "30"
    },
    "times": {
        "unlimited": true
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "httpRequest": {
        "headers": {
            "Host": ["api.stripe.com"]
        }
    },
    "httpForward": {
        "host": "api.stripe.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 0.5,
        "retryAfter": "30"
    },
    "times": {
        "unlimited": true
    }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "headers": {
            "Host": ["api.stripe.com"]
        }
    },
    "httpForward": {
        "host": "api.stripe.com",
        "port": 443,
        "scheme": "HTTPS"
    },
    "chaos": {
        "errorStatus": 429,
        "errorProbability": 0.5,
        "retryAfter": "30"
    },
    "times": {
        "unlimited": true
    }
}'
```

<!-- /tabs -->

Requests to other hosts pass through normally (the default `attemptToProxyIfNoMatchingExpectation` is `true`). Only
requests matching the expectation receive chaos injection.

## Pattern 3: sidecar proxy

Run mock-server as a sidecar container in the same pod as your application. This keeps the proxy co-located with the
application and avoids a separate Deployment.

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
        # Your application
        - name: order-service
          image: order-service:latest
          env:
            - name: INVENTORY_SERVICE_URL
              value: "http://localhost:1080"
        # mock-server sidecar — forwards to the real inventory service
        - name: mockserver-sidecar
          image: quay.io/oxidestack/mock-server:9.2.0-rc.1
          ports:
            - containerPort: 1080
          env:
            - name: MOCKSERVER_LOG_LEVEL
              value: "INFO"
            # Forward all unmatched requests to the real inventory service
            - name: MOCKSERVER_PROXY_REMOTE_HOST
              value: "inventory-service.production.svc.cluster.local"
            - name: MOCKSERVER_PROXY_REMOTE_PORT
              value: "8080"
```

With `MOCKSERVER_PROXY_REMOTE_HOST` and `MOCKSERVER_PROXY_REMOTE_PORT` set, mock-server forwards all unmatched requests
to the real inventory service. Add expectations with chaos profiles for specific paths to inject faults:

#### Forward expectation with chaos: code examples

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpForward.forward;
import static org.mockserver.model.HttpChaosProfile.httpChaosProfile;

new MockServerClient("localhost", 1080)
    .when(
        request()
            .withPath("/inventory/check")
    )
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
var mockServerClient = require('mockserver-client').mockServerClient;
mockServerClient("localhost", 1080).mockAnyResponse({
    "httpRequest": {
        "path": "/inventory/check"
    },
    "httpForward": {
        "host": "inventory-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 1.0,
        "succeedFirst": 3,
        "failRequestCount": 5
    },
    "times": {
        "unlimited": true
    }
}).then(
    function () {
        console.log("expectation created");
    },
    function (error) {
        console.log(error);
    }
);
```

**Python**

```python
from mockserver.client import MockServerClient
from mockserver.models import Expectation, HttpRequest, HttpForward, HttpChaosProfile, Times

client = MockServerClient("localhost", 1080)
client.upsert(Expectation(
    http_request=HttpRequest(path="/inventory/check"),
    http_forward=HttpForward(
        host="inventory-service.production.svc.cluster.local",
        port=8080,
        scheme="HTTP"
    ),
    chaos=HttpChaosProfile(
        error_status=500,
        error_probability=1.0,
        succeed_first=3,
        fail_request_count=5
    ),
    times=Times(unlimited=True)
))
```

**Ruby**

```ruby
require 'mockserver-client'

client = MockServer::Client.new('localhost', 1080)
client.when(
    MockServer::HttpRequest.new(path: '/inventory/check')
).with_chaos(
    MockServer::HttpChaosProfile.new(
        error_status: 500,
        error_probability: 1.0,
        succeed_first: 3,
        fail_request_count: 5
    )
).forward(
    MockServer::HttpForward.new(
        host: 'inventory-service.production.svc.cluster.local',
        port: 8080,
        scheme: 'HTTP'
    )
)
```

**Go**

```go
package main

import (
    "bytes"
    "net/http"
)

func main() {
    body := []byte(`{
    "httpRequest": {
        "path": "/inventory/check"
    },
    "httpForward": {
        "host": "inventory-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 1.0,
        "succeedFirst": 3,
        "failRequestCount": 5
    },
    "times": {
        "unlimited": true
    }
}`)
    req, _ := http.NewRequest("PUT",
        "http://localhost:1080/mockserver/expectation",
        bytes.NewReader(body))
    req.Header.Set("Content-Type", "application/json")
    http.DefaultClient.Do(req)
}
```

**.NET**

```csharp
using System.Net.Http;
using System.Text;

using var httpClient = new HttpClient();
var json = @"{
    ""httpRequest"": {
        ""path"": ""/inventory/check""
    },
    ""httpForward"": {
        ""host"": ""inventory-service.production.svc.cluster.local"",
        ""port"": 8080,
        ""scheme"": ""HTTP""
    },
    ""chaos"": {
        ""errorStatus"": 500,
        ""errorProbability"": 1.0,
        ""succeedFirst"": 3,
        ""failRequestCount"": 5
    },
    ""times"": {
        ""unlimited"": true
    }
}";
await httpClient.PutAsync(
    "http://localhost:1080/mockserver/expectation",
    new StringContent(json, Encoding.UTF8, "application/json")
);
```

**Rust**

```rust
use reqwest::blocking::Client;

let client = Client::new();
let body = r#"{
    "httpRequest": {
        "path": "/inventory/check"
    },
    "httpForward": {
        "host": "inventory-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 1.0,
        "succeedFirst": 3,
        "failRequestCount": 5
    },
    "times": {
        "unlimited": true
    }
}"#;
client.put("http://localhost:1080/mockserver/expectation")
    .header("Content-Type", "application/json")
    .body(body.to_string())
    .send()
    .unwrap();
```

**PHP**

```php
$json = <<<'JSON'
{
    "httpRequest": {
        "path": "/inventory/check"
    },
    "httpForward": {
        "host": "inventory-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 1.0,
        "succeedFirst": 3,
        "failRequestCount": 5
    },
    "times": {
        "unlimited": true
    }
}
JSON;

$ch = curl_init('http://localhost:1080/mockserver/expectation');
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => 'PUT',
    CURLOPT_POSTFIELDS     => $json,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json; charset=utf-8'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);
```

**REST API**

```bash
curl -v -X PUT "http://localhost:1080/mockserver/expectation" -d '{
    "httpRequest": {
        "path": "/inventory/check"
    },
    "httpForward": {
        "host": "inventory-service.production.svc.cluster.local",
        "port": 8080,
        "scheme": "HTTP"
    },
    "chaos": {
        "errorStatus": 500,
        "errorProbability": 1.0,
        "succeedFirst": 3,
        "failRequestCount": 5
    },
    "times": {
        "unlimited": true
    }
}'
```

<!-- /tabs -->

This example lets the first 3 requests to `/inventory/check` succeed, then injects 500 errors on requests 4 through 8,
and recovers to normal responses after that. This is useful for testing retry logic and circuit breakers. See [Chaos testing](chaos-testing.md#stateful--count-based-faults) for more on `succeedFirst` and `failRequestCount`.

## Deploying with Helm

[This project's Helm chart](installation.md#kubernetes) deploys a standalone mock-server instance; its values are named
as MockServer's chart names them. You can configure it as a reverse proxy using `app.proxyRemoteHost` and
`app.proxyRemotePort` (which map to the `PROXY_REMOTE_HOST` and `PROXY_REMOTE_PORT` environment variables in the
Deployment template), and inject a `mockserver.properties` file via the chart's `app.config` values for additional
settings.

```bash nocheck
# Install mock-server as a reverse proxy for the inventory service
helm install inventory-chaos oci://quay.io/oxidestack/charts/mock-server --version 9.2.0 \
  --set app.proxyRemoteHost="inventory-service.production.svc.cluster.local" \
  --set app.proxyRemotePort="8080" \
  --set service.type=ClusterIP
```

Then create forward expectations with chaos profiles via the mock-server API (using `curl`, a client library, or the
dashboard UI).

The Helm chart does **not** have a built-in sidecar template. For sidecar deployments, add mock-server as a container
directly in your application's Deployment manifest as shown in [Pattern 3](#pattern-3-sidecar-proxy) above.

## HTTPS interception

mock-server can intercept and forward HTTPS traffic, but clients must **trust mock-server's Certificate Authority (CA)**
for this to work. mock-server dynamically generates TLS certificates for upstream hosts, signed by its CA. Without
trust, clients will reject mock-server's certificates with TLS handshake errors.

**How to establish trust:**

- **Default CA:** mock-server ships with a default CA certificate (`CertificateAuthorityCertificate.pem`, the same as
  MockServer's) built into the server. Add this certificate to your application's trust store.
- **Dynamic CA:** Set `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=true` and
  `MOCKSERVER_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=/certs` to generate a unique CA on startup. Mount the output
  directory as a shared volume between the mock-server container and your application container, then add the generated
  CA PEM to your application's trust store.
- **Custom CA:** Provide your own CA certificate and private key via `mockserver.certificateAuthorityCertificate` and
  `mockserver.certificateAuthorityPrivateKey`.

**For JVM applications**, add the CA certificate to the JVM trust store:

```sh
keytool -import -trustcacerts -keystore $JAVA_HOME/lib/security/cacerts \
  -storepass changeit -noprompt -alias mockserver-ca \
  -file /certs/CertificateAuthorityCertificate.pem
```

**For non-JVM applications**, mount the CA PEM file and configure the application or OS trust store (e.g.
`SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`, or `NODE_EXTRA_CA_CERTS`).

See [HTTPS and TLS](tls.md) for full details on the server's TLS architecture, including mTLS and custom certificate chains.

**Important:** mock-server proxies and mocks at L7 (HTTP/HTTPS), but it **can** be placed in-path transparently via
Linux iptables `REDIRECT` / `TPROXY` (set `transparentProxyEnabled` to `true` — see [Transparent
proxy](transparent-proxy.md)), and it can inject transport-layer faults via TCP-Layer Chaos. It does not rewrite or
manipulate arbitrary raw (non-HTTP) packets.

## Selective chaos scope

Chaos is injected only for requests that match an expectation with a chaos profile. All other requests are either
handled by other expectations or, if `attemptToProxyIfNoMatchingExpectation` is `true` (the default), forwarded to the
original destination unchanged.

This means you can inject chaos into specific hosts, paths, or header combinations while leaving everything else
untouched. For example, you could inject latency into calls to `/api/slow-endpoint` while leaving `/api/fast-endpoint`
and all other paths operating normally.

The `attemptToProxyIfNoMatchingExpectation` property (environment variable:
`MOCKSERVER_ATTEMPT_TO_PROXY_IF_NO_MATCHING_EXPECTATION`) controls what happens to unmatched requests. When `true`
(default), unmatched requests are forwarded to their original destination based on the Host header. When `false`,
unmatched requests receive a 404. See [Configuration](configuration.md) for details.

## FAQ

### How do I inject faults into a service's external API calls in Kubernetes?

Deploy mock-server as a sidecar or standalone proxy in your Kubernetes cluster, set your application's `HTTP_PROXY` /
`HTTPS_PROXY` environment variables to point at mock-server, and create forward expectations with chaos profiles for the
target hosts. mock-server forwards requests to the real upstream and probabilistically injects errors or latency into
the responses it relays back. See [Pattern 2: egress or forward proxy](#pattern-2-egress-or-forward-proxy) above.

### How do I make a dependency intermittently fail in a cluster?

Place mock-server between your application and the dependency using a Kubernetes Service that routes to mock-server
instead of the real backend. Create a forward expectation that sends requests to the real upstream host and attach a
chaos profile with an `errorStatus` (e.g. 503), an `errorProbability` (e.g. 0.3 for 30% failures), and optionally a
`latency` delay. Only matched requests get chaos; other traffic passes through normally. See [Pattern 1: reverse
proxy](#pattern-1-reverse-proxy-in-front-of-a-dependency) above.

### Does mock-server support transparent traffic interception in Kubernetes?

Yes. Set `transparentProxyEnabled` to `true` and mock-server intercepts traffic redirected to it by iptables REDIRECT /
TPROXY rules, using the original destination (or the `Host` header) to choose the forwarding target — see [Transparent
proxy](transparent-proxy.md) for setup. Alternatively, route traffic explicitly via `HTTP_PROXY` / `HTTPS_PROXY`
environment variables, a Kubernetes Service, or the `proxyRemoteHost` / `proxyRemotePort` configuration.

### How do I intercept HTTPS traffic through mock-server in Kubernetes?

Clients must trust mock-server's Certificate Authority (CA). mock-server dynamically generates TLS certificates signed
by its CA. You can use the default CA certificate bundled with mock-server, generate a unique one with
`dynamicallyCreateCertificateAuthorityCertificate`, or provide your own CA. Add the CA certificate to your application's
trust store. See [HTTPS interception](#https-interception) above and [HTTPS and TLS](tls.md).

## Related pages

- [Chaos testing](chaos-testing.md) — chaos profile fields, examples, and compatibility table
- [Chaos orchestrators](chaos-orchestrators.md) — Chaos Toolkit, AWS FIS, Azure Chaos Studio and LitmusChaos recipes
  against the control plane
- [Network latency](network-latency.md) — use the same in-path deployment to capture per-request timing, export HAR with
  breakdowns, and track latency percentiles
- [HTTPS and TLS](tls.md) — CA certificates, mTLS, and TLS trust chains
- [Configuration](configuration.md) — all properties including `proxyRemoteHost`, `proxyRemotePort`, and
  `attemptToProxyIfNoMatchingExpectation`
- [Isolating a single service](isolating-single-service.md) — using mock-server as a reverse proxy to isolate a service
  for debugging

---

*Derived from MockServer's documentation, [Chaos Proxy in Kubernetes](https://www.mock-server.com/mock_server/chaos_testing_kubernetes.html),
© the MockServer authors, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and
changed for mock-server; the changes are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE).*
