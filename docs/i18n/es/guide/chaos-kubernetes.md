# Proxy de caos en Kubernetes

<!-- languages:begin -->
[English](../../../guide/chaos-kubernetes.md) · [Русский](../../ru/guide/chaos-kubernetes.md) · [中文](../../zh/guide/chaos-kubernetes.md) · **Español**
<!-- languages:end -->
<!-- translation of docs/guide/chaos-kubernetes.md: aceb2a1447d3 -->

Para ver cómo se las arregla un servicio cuando falla una dependencia, pon mock-server entre ambos en el clúster: reenvía
cada petición a la dependencia real y, para las peticiones que elijas, responde con un error, añade latencia o hace
fallar una racha de llamadas. No se simula nada; el tráfico es real. Esta página muestra tres lugares donde ponerlo, un
Service delante de la dependencia, un proxy para las llamadas salientes y un sidecar, y cómo configurar los fallos. Los
fallos en sí están en [Pruebas de caos](chaos-testing.md).

Los ejemplos siguen un servicio de pedidos del clúster que llama a un `payment-service` interno, a un
`inventory-service` interno y a `api.stripe.com`, externo.

```mermaid
flowchart LR
    accTitle: mock-server en la ruta de la petición reenvía a la dependencia real e inyecta fallos en las peticiones elegidas
    O[order-service] -->|POST /payments/charge| M[mock-server]
    M -->|reenvío| P[payment-service]
    P -->|200| M
    M -->|30 % pasan a 503, todas 200 ms después| O
```

## Cómo funciona

1. **Despliega mock-server** en el clúster: como un Deployment con un Service, como un contenedor en el pod de la
   aplicación o con el chart de Helm de este proyecto ([Kubernetes](../../../guide/kubernetes.md)).
2. **Haz pasar el tráfico de la aplicación por él**: apunta la aplicación a un Service de mock-server, fija sus
   `HTTP_PROXY` y `HTTPS_PROXY`, o dale a un sidecar un upstream fijo con `proxyRemoteHost` y `proxyRemotePort`.
3. **Crea expectativas de reenvío con un perfil de caos.** mock-server reenvía al servicio real las peticiones con las
   que coinciden y aplica el perfil a lo que vuelve.
4. **Todo lo demás pasa de largo.** Una petición que no coincide con ninguna expectativa se reenvía sin cambios al host
   que nombra, mientras `attemptToProxyIfNoMatchingExpectation` sea `true`, su valor por defecto. Con `false`, recibe
   `404`.

mock-server trabaja con peticiones HTTP. Cuando no se puede apuntar la aplicación a él en absoluto, el tráfico se puede
redirigir hacia él ([Proxy transparente](../../../guide/transparent-proxy.md)); las expectativas siguen siendo las mismas.

El `chaos` de una expectativa se aplica a sus acciones de reenvío: `httpForward`, una plantilla de reenvío, un callback
de clase de reenvío, `httpOverrideForwardedRequest` y un reenvío con validación. No se aplica a un callback de objeto de
reenvío ni a las peticiones que no coinciden con nada. El mismo perfil en un `httpResponse` rompe en cambio una respuesta
simulada.

## Delante de una dependencia

Ejecuta mock-server como un Deployment propio con un Service, y haz que la aplicación llame a ese Service donde llamaba a
la dependencia.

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

Después dile dónde está el servicio real y qué romper: reenviar cada petición de pago, responder con `503` al 30 % de
ellas y retrasarlas todas 200 ms.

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

El servicio de pedidos llama ahora a `payment-service-chaos:8080`; cuando termine la prueba, apúntalo de nuevo a
`payment-service:8080`.

### Más de una réplica

Las expectativas y los perfiles de servicio viven en el pod que los recibió. Con una réplica, ese es el único pod. Para
ejecutar varias réplicas tras el Service, ejecútalas como un clúster con estado replicado
([Despliegue centralizado](centralised-deployment.md)): las expectativas y los perfiles de host registrados en cualquier
réplica se aplican entonces en todas ellas.

## Un proxy para las llamadas salientes

Para romper una API externa sin tocar ningún nombre de host, haz de mock-server el proxy HTTP de la aplicación. Mantén
alejado de él el tráfico propio del clúster con `NO_PROXY`:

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

Después limita la tasa de la mitad de las llamadas a Stripe: reciben `429 Too Many Requests` con `Retry-After: 30`, y el
resto llega a Stripe. Las llamadas a cualquier otro host pasan intactas. HTTPS requiere que la aplicación
[confíe en la autoridad de certificación de mock-server](#https).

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

Un error inyectado lleva un cuerpo JSON que dice que fue inyectado:

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 30
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

## Un sidecar en el pod de la aplicación

Un contenedor de mock-server en el propio pod de la aplicación no necesita un Deployment propio. Dale el servicio real
como su upstream fijo, con `MOCKSERVER_PROXY_REMOTE_HOST` y `MOCKSERVER_PROXY_REMOTE_PORT`, y apunta la aplicación a
`localhost:1080`. Toda petición con la que no coincida ninguna expectativa va entonces a ese upstream:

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

Después rompe una ruta según un calendario. Este perfil deja pasar las 3 primeras comprobaciones de stock, hace fallar
las 5 siguientes con `500` y deja pasar de nuevo todas las que vienen después, lo que muestra si los reintentos y el
cortacircuitos del servicio de pedidos se abren y se cierran como se pretende:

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

Ocho comprobaciones de stock seguidas obtienen entonces `200 200 200 500 500 500 500 500`, y la novena `200`.

## Con el chart de Helm

El chart de este proyecto despliega mock-server como un Deployment y un Service propios, que es el primer patrón.
`app.proxyRemoteHost` y `app.proxyRemotePort` fijan su upstream fijo, y `app.config.properties` admite más ajustes como
el texto de un archivo `mockserver.properties`:

```sh
helm upgrade --install inventory-chaos oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set app.proxyRemoteHost=inventory-service.production.svc.cluster.local \
  --set-string app.proxyRemotePort=8080 \
  --set service.type=ClusterIP
```

Después crea las expectativas de reenvío con un cliente, `curl` o el [panel](../../../guide/dashboard.md). El chart no tiene sidecar:
para el tercer patrón, añade el contenedor al Deployment de la aplicación como se muestra.

## HTTPS

mock-server responde a HTTPS con certificados que genera para cada host, firmados por su autoridad de certificación, de
modo que la aplicación debe confiar en esa autoridad o sus handshakes TLS fallan. Tres formas de tener una:

- **La autoridad integrada**, por defecto. Obtén su certificado del servidor y añádelo al almacén de confianza de la
  aplicación:

  ```bash
  curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
  ```

- **Una que el servidor genera al arrancar**, única para él: fija
  `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=true` y
  `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=/certs`, y comparte `/certs` como volumen entre el
  contenedor de mock-server y el de la aplicación. El `app.dynamicCertificateDir.enabled=true` del chart monta un
  directorio escribible para ello.
- **La tuya propia**, con `certificateAuthorityCertificate` y `certificateAuthorityPrivateKey`.

Una JVM confía en ella una vez que está en el almacén de confianza de la JVM:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem -cacerts -storepass changeit -noprompt
```

Otros entornos de ejecución leen un archivo nombrado por `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE` (`requests` de Python) o
`NODE_EXTRA_CA_CERTS` (Node.js). [HTTPS y TLS](../../../guide/tls.md) tiene el resto, TLS mutuo incluido.

mock-server rompe peticiones y respuestas HTTP, y conexiones TCP con el [caos en la capa TCP](chaos-testing.md); no
cambia paquetes de otros protocolos.

## Solo las peticiones que elijas

Los fallos solo alcanzan a las peticiones con las que coincide una expectativa con un perfil de caos. Elígelas por host,
ruta, método o cabecera como con cualquier expectativa: latencia en `/api/search` y nada en `/api/orders`, errores para
la cabecera de un inquilino y ninguno para los demás. Todo lo demás lo responden otras expectativas o se reenvía sin
cambios.

Para romper de una vez todos los reenvíos a un host, sin un `chaos` en cada expectativa, registra un perfil para el host
con `PUT /mockserver/serviceChaos` ([Orquestadores de caos](chaos-orchestrators.md)).

## Adónde ir después

| Para | Lee |
| --- | --- |
| elegir y combinar fallos: errores, latencia, caídas, cuerpos lentos, cuotas, interrupciones | [Pruebas de caos](chaos-testing.md) |
| ejecutar un experimento desde Chaos Toolkit, AWS FIS, Azure Chaos Studio o LitmusChaos | [Orquestadores de caos](chaos-orchestrators.md) |
| redirigir el tráfico a mock-server sin cambiar la aplicación | [Proxy transparente](../../../guide/transparent-proxy.md) |
| medir los tiempos de cada petición a través del mismo proxy | [Latencia de red](../../../guide/network-latency.md) |
| poner mock-server delante de un servicio para depurarlo | [Aislar un solo servicio](../../../guide/isolating-single-service.md) |
