# Прокси хаоса в Kubernetes

<!-- languages:begin -->
[English](../../../guide/chaos-kubernetes.md) · **Русский** · [中文](../../zh/guide/chaos-kubernetes.md) · [Español](../../es/guide/chaos-kubernetes.md)
<!-- languages:end -->
<!-- translation of docs/guide/chaos-kubernetes.md: aceb2a1447d3 -->

Чтобы увидеть, как сервис справляется со сбоем зависимости, поставьте mock-server между ними в кластере: он пересылает
каждый запрос настоящей зависимости, а на выбранные вами запросы отвечает ошибкой, добавляет задержку или вместо этого
обрывает серию вызовов. Ничего не имитируется; трафик настоящий. Эта страница показывает три места, куда его можно
поставить: Service перед зависимостью, прокси для исходящих вызовов и sidecar, а также как задавать сбои. Сами сбои
описаны в разделе [Тестирование хаосом](chaos-testing.md).

Примеры построены на сервисе заказов в кластере, который обращается к внутреннему `payment-service`, внутреннему
`inventory-service` и внешнему `api.stripe.com`.

```mermaid
flowchart LR
    accTitle: mock-server на пути запроса пересылает настоящей зависимости и вносит сбои в выбранные запросы
    O[order-service] -->|POST /payments/charge| M[mock-server]
    M -->|пересылка| P[payment-service]
    P -->|200| M
    M -->|30% становятся 503, все на 200 мс позже| O
```

## Как это работает

1. **Разверните mock-server** в кластере: как Deployment с Service, как контейнер в поде приложения или с Helm-чартом
   этого проекта ([Kubernetes](../../../guide/kubernetes.md)).
2. **Направьте трафик приложения через него**: укажите приложению Service mock-server, задайте его `HTTP_PROXY` и
   `HTTPS_PROXY` либо дайте sidecar фиксированный вышестоящий сервер через `proxyRemoteHost` и `proxyRemotePort`.
3. **Создайте ожидания пересылки с профилем хаоса.** mock-server пересылает подошедшие им запросы настоящему сервису и
   применяет профиль к тому, что вернулось.
4. **Всё остальное проходит насквозь.** Запрос, не подошедший ни одному ожиданию, пересылается без изменений хосту,
   который он называет, пока `attemptToProxyIfNoMatchingExpectation` равно `true` (это значение по умолчанию). При
   `false` он получает `404`.

mock-server работает с HTTP-запросами. Если приложение вообще нельзя направить на него, трафик можно перенаправить на
него иначе ([Прозрачный прокси](../../../guide/transparent-proxy.md)); ожидания остаются теми же.

`chaos` ожидания применяется к его действиям пересылки: `httpForward`, шаблону пересылки, обратному вызову класса
пересылки, `httpOverrideForwardedRequest` и пересылке с проверкой. К обратному вызову объекта пересылки и к запросам,
которым ничто не подошло, он не применяется. Тот же профиль на `httpResponse` ломает вместо этого имитированный ответ.

## Перед зависимостью

Запустите mock-server как отдельный Deployment с Service и пусть приложение обращается к этому Service там, где
обращалось к зависимости.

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

Затем скажите ему, где настоящий сервис и что ломать: пересылать каждый запрос платежа, на 30% отвечать `503` и
задерживать все на 200 мс.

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

Теперь сервис заказов обращается к `payment-service-chaos:8080`; когда тест закончен, верните его на
`payment-service:8080`.

### Больше одной реплики

Ожидания и профили сервисов живут в поде, который их получил. При одной реплике это единственный под. Чтобы запустить
несколько реплик за Service, запустите их как кластер с реплицируемым состоянием
([Централизованное развёртывание](centralised-deployment.md)): ожидания и профили хостов, зарегистрированные на любой
реплике, тогда действуют на всех.

## Прокси для исходящих вызовов

Чтобы сломать внешний API, не трогая ни одного имени хоста, сделайте mock-server HTTP-прокси приложения. Оградите от
него собственный трафик кластера через `NO_PROXY`:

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

Затем ограничьте частоту половины вызовов к Stripe: они получают `429 Too Many Requests` с `Retry-After: 30`, а
остальные доходят до Stripe. Вызовы к любым другим хостам проходят нетронутыми. Для HTTPS приложение должно
[доверять центру сертификации mock-server](#https).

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

Внесённая ошибка несёт JSON-тело, сообщающее, что она внесена:

```text
HTTP/1.1 429 Too Many Requests
content-type: application/json
Retry-After: 30
content-length: 73

{"error":{"type":"chaos_injected","message":"injected HTTP chaos error"}}
```

## Sidecar в поде приложения

Контейнеру mock-server в поде самого приложения собственный Deployment не нужен. Дайте ему настоящий сервис как
фиксированный вышестоящий через `MOCKSERVER_PROXY_REMOTE_HOST` и `MOCKSERVER_PROXY_REMOTE_PORT` и направьте приложение
на `localhost:1080`. Каждый запрос, которому не подошло ни одно ожидание, тогда уходит на этот вышестоящий сервер:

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

Затем сломайте один путь по расписанию. Этот профиль пропускает первые 3 проверки остатков, следующие 5 обрывает с `500` и
снова пропускает каждую после них, что показывает, открываются и закрываются ли повторные попытки и размыкатель цепи
сервиса заказов так, как задумано:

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

Восемь проверок остатков подряд тогда получают `200 200 200 500 500 500 500 500`, а девятая — `200`.

## С Helm-чартом

Чарт этого проекта разворачивает mock-server как отдельный Deployment и Service, то есть по первому шаблону.
`app.proxyRemoteHost` и `app.proxyRemotePort` задают его фиксированный вышестоящий сервер, а `app.config.properties`
принимает остальные настройки как текст файла `mockserver.properties`:

```sh
helm upgrade --install inventory-chaos oci://quay.io/oxidestack/charts/mock-server --version 9.2.1 \
  --set app.proxyRemoteHost=inventory-service.production.svc.cluster.local \
  --set-string app.proxyRemotePort=8080 \
  --set service.type=ClusterIP
```

Затем создайте ожидания пересылки клиентом, `curl` или [панелью](../../../guide/dashboard.md). В чарте нет sidecar: для третьего
шаблона добавьте контейнер в Deployment приложения, как показано выше.

## HTTPS

mock-server отвечает по HTTPS сертификатами, которые создаёт для каждого хоста и подписывает своим центром
сертификации, поэтому приложение должно доверять этому центру, иначе его TLS-рукопожатия завершатся ошибкой. Три способа
его получить:

- **Встроенный центр сертификации**, по умолчанию. Получите его сертификат с сервера и добавьте в хранилище доверия
  приложения:

  ```bash
  curl -s http://localhost:1080/mockserver/proxyConfiguration | jq -r .caCertificatePem > mock-server-ca.pem
  ```

- **Центр, который сервер создаёт при запуске**, уникальный для него: задайте
  `MOCKSERVER_DYNAMICALLY_CREATE_CERTIFICATE_AUTHORITY_CERTIFICATE=true` и
  `MOCKSERVER_CERTIFICATE_DIRECTORY_TO_SAVE_DYNAMIC_SSL_CERTIFICATE=/certs` и сделайте `/certs` общим томом контейнера
  mock-server и контейнера приложения. `app.dynamicCertificateDir.enabled=true` в чарте монтирует для этого каталог,
  доступный на запись.
- **Собственный**, через `certificateAuthorityCertificate` и `certificateAuthorityPrivateKey`.

JVM доверяет ему, когда он в хранилище доверия JVM:

```sh
keytool -importcert -alias mock-server-ca -file mock-server-ca.pem -cacerts -storepass changeit -noprompt
```

Другие среды выполнения читают файл, названный в `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE` (`requests` в Python) или
`NODE_EXTRA_CA_CERTS` (Node.js). Остальное, включая взаимный TLS, описано в разделе [HTTPS и TLS](../../../guide/tls.md).

mock-server ломает HTTP-запросы и ответы, а также TCP-соединения через [хаос уровня TCP](chaos-testing.md); пакеты
других протоколов он не меняет.

## Только выбранные вами запросы

Сбои достигают только запросов, которым подходит ожидание с профилем хаоса. Выбирайте их по хосту, пути, методу или
заголовку, как для любого ожидания: задержка на `/api/search` и ничего на `/api/orders`, ошибки для заголовка одного
арендатора и ни одной для остальных. Всё остальное получает ответ от других ожиданий или пересылается без изменений.

Чтобы сломать сразу все пересылки на хост, не ставя `chaos` в каждое ожидание, зарегистрируйте профиль для хоста через
`PUT /mockserver/serviceChaos` ([Оркестраторы хаоса](chaos-orchestrators.md)).

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| выбирать и сочетать сбои: ошибки, задержки, обрывы, медленные тела, квоты, отказы | [Тестирование хаосом](chaos-testing.md) |
| запустить эксперимент из Chaos Toolkit, AWS FIS, Azure Chaos Studio или LitmusChaos | [Оркестраторы хаоса](chaos-orchestrators.md) |
| перенаправить трафик на mock-server, не меняя приложение | [Прозрачный прокси](../../../guide/transparent-proxy.md) |
| измерить время каждого запроса через тот же прокси | [Сетевая задержка](../../../guide/network-latency.md) |
| поставить mock-server перед одним сервисом, чтобы отладить его | [Изоляция одного сервиса](../../../guide/isolating-single-service.md) |
