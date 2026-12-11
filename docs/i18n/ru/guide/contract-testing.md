# Контрактное тестирование

<!-- languages:begin -->
[English](../../../guide/contract-testing.md) · **Русский** · [中文](../../zh/guide/contract-testing.md) · [Español](../../es/guide/contract-testing.md)
<!-- languages:end -->
<!-- translation of docs/guide/contract-testing.md: 225ba644fc90 -->

Контракт полезен, только пока его соблюдают обе стороны. mock-server проверяет это тремя способами: он обращается к
работающему сервису с запросом на каждую операцию его спецификации OpenAPI и проверяет ответы, сверяет со спецификацией
трафик, который уже видел, и работает с контрактами Pact, написанными потребителями.

| У вас есть | Вы хотите узнать | Используйте |
| --- | --- | --- |
| спецификация OpenAPI и работающий сервис | отвечает ли сервис так, как сказано в спецификации? | [Проверка сервиса по его спецификации](#проверка-сервиса-по-его-спецификации) |
| спецификация OpenAPI и записанный трафик | соответствовали ли ей запросы и ответы, прошедшие через сервер? | [Проверка записанного трафика](#проверка-записанного-трафика-по-спецификации) |
| контракт Pact | соблюдают ли его мои имитации или он может заменить провайдера? | [Pact](../../../guide/pact.md) |

В примерах используется сервис заказов с двумя операциями, `GET /orders/{id}` и `POST /orders`.

## Проверка сервиса по его спецификации

`PUT /mockserver/contractTest` принимает спецификацию и базовый URL сервиса. Для каждой операции он строит один пример
запроса, отправляет его и сверяет ответ с объявленными ответами операции:

```mermaid
sequenceDiagram
    accTitle: Прогон контрактного теста
    accDescr: Тест просит mock-server выполнить контрактный тест; mock-server отправляет сервису по одному примеру запроса на операцию и возвращает отчёт.
    participant T as Ваш тест или конвейер
    participant M as mock-server
    participant S as Сервис заказов
    T->>M: PUT /mockserver/contractTest, spec и baseUrl
    M->>S: GET /orders/7
    S-->>M: 200, заказ
    M->>S: POST /orders, {"sku": "42"}
    S-->>M: 404
    M-->>T: 200, отчёт: getOrder пройден, createOrder не пройден
```

Здесь тестируемый сервис — сам сервер, где ожидание заменяет `GET /orders/{id}` сервиса заказов, а для `POST /orders`
ничего нет:

```bash status=201
curl -s -o /dev/null -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponse": {
    "statusCode": 200,
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"id\": 7, \"status\": \"shipped\"}"
  }
}'
```

Сохраните спецификацию сервиса заказов как `orders.yaml` и запустите тест. Спецификация передаётся строкой в теле запроса,
которую здесь собирает `jq`:

```bash
cat > orders.yaml <<'YAML'
openapi: 3.0.0
info: { title: Orders API, version: 1.0.0 }
paths:
  /orders/{id}:
    get:
      operationId: getOrder
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer }, example: 7 }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema:
                type: object
                required: [id, status]
                properties: { id: { type: integer }, status: { type: string } }
  /orders:
    post:
      operationId: createOrder
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { sku: { type: string } }, example: { sku: "42" } }
      responses:
        "201": { description: created }
YAML
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' |
  curl -s -X PUT http://localhost:1080/mockserver/contractTest -d @-
```

Ответ — `200` всякий раз, когда прогон завершился; `allPassed` говорит, соблюдает ли сервис контракт:

```json
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{id}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 404,
    "passed" : false,
    "validationErrors" : [ "response status code 404 not defined in OpenAPI spec for operation createOrder - defined response status codes are 201" ]
  } ]
}
```

Добавьте в тело `"operationId": "getOrder"`, чтобы выполнить только одну операцию.

### Из тестового кода

У клиента Java есть `contractTest(spec, baseUrl)` и `contractTest(spec, baseUrl, operationId)`, которые возвращают
`ContractReport` (`total()`, `passed()`, `failed()`, `allPassed()`, `results()`). Каждый `ContractResult` делит ошибки на
`requestErrors()` и `responseErrors()`, тогда как в отчёте REST один список `validationErrors`. У остальных клиентов
помощника нет: отправьте запрос как JSON.

<!-- tabs -->

**Java**

```java
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

MockServerClient.ContractReport report =
    mockServer.contractTest("https://orders.example.com/openapi.yaml", "https://orders.example.com");

for (MockServerClient.ContractResult result : report.results()) {
    System.out.println(result.method() + " " + result.path() + (result.passed() ? " passed" : " failed"));
    result.responseErrors().forEach(error -> System.out.println("  " + error));
}
assertTrue(report.allPassed());
```

**JavaScript**

```javascript
const response = await fetch('http://localhost:1080/mockserver/contractTest', {
  method: 'PUT',
  body: JSON.stringify({
    spec: 'https://orders.example.com/openapi.yaml',
    baseUrl: 'https://orders.example.com',
  }),
});
const report = await response.json();
for (const result of report.results) {
  console.log(result.method, result.path, result.passed ? 'passed' : 'failed', result.validationErrors);
}
```

**Python**

```python
import json
import urllib.request

request = urllib.request.Request(
    "http://localhost:1080/mockserver/contractTest",
    data=json.dumps({
        "spec": "https://orders.example.com/openapi.yaml",
        "baseUrl": "https://orders.example.com",
    }).encode(),
    method="PUT",
)
with urllib.request.urlopen(request) as response:
    report = json.load(response)
assert report["allPassed"], report["results"]
```

**REST API**

```sh nocheck
curl -s -X PUT http://localhost:1080/mockserver/contractTest -d '{
  "spec": "https://orders.example.com/openapi.yaml",
  "baseUrl": "https://orders.example.com"
}'
```

<!-- /tabs -->

Здесь указан сервис, до которого проверка примеров достать не может, поэтому она эти блоки не запускает.

### Как строятся запросы

Для каждой операции параметры пути, параметры запроса, обязательные заголовки и тело берутся из значений `example` и
`examples` спецификации и значений схемы по умолчанию; если их нет, значение порождается по типу схемы. Параметр пути, у
которого нет ни того ни другого, становится текстом `example`. Операция проходит, когда статус ответа — один из
объявленных ею, а тело соответствует схеме этого ответа; сообщения валидатора копируются в отчёт как есть.

### Запрос и ответы

| Поле | Обязательно | Значение |
| --- | --- | --- |
| `spec` | да | Спецификация: URL, путь в файловой системе сервера (не вызывающего) или сам текст, JSON или YAML, строкой. Принимается также как `specUrlOrPayload`. Объект JSON на её месте не читается. |
| `baseUrl` | да | Где слушает тестируемый сервис: `http://localhost:8080`. |
| `operationId` | нет | Выполнить только эту операцию. |

| Статус | Значение |
| --- | --- |
| `200` | Прогон завершился; читайте `allPassed`. |
| `400` | Нет `spec` или `baseUrl` либо спецификация не разбирается. Тело говорит, что именно: `{"error":"request body must contain a \"baseUrl\" — the base URL of the service under test"}`. |
| `403` | Хост из `baseUrl` заблокирован политикой перенаправления сервера (`forwardProxyBlockPrivateNetworks`, `forwardProxyDeniedHosts`, `forwardProxyAllowedHosts`), как и для forward. |
| `503` | Сервер останавливается и не начал прогон. |

## Проверка записанного трафика по спецификации

`PUT /mockserver/trafficValidate` ничего не отправляет. Он берёт запросы, которые записал сервер, и ответы, которые тот
дал, будь они имитированы или проксированы, находит операцию каждого запроса в спецификации и проверяет запрос по
параметрам операции и схеме тела, а ответ — по объявленным ответам. Запускайте его после набора тестов или после сеанса
проксирования настоящего трафика, чтобы узнать, соответствовало ли контракту то, что прошло по сети.

Очистив записанные запросы сервера, отправьте два запроса: один объявлен в спецификации, другой нет:

```bash
curl -s -o /dev/null -X PUT "http://localhost:1080/mockserver/clear?type=log"
curl -s -o /dev/null http://localhost:1080/orders/7
```

```bash status=404
curl -s -o /dev/null http://localhost:1080/orders/7/invoice
```

Затем сверьте их с `orders.yaml` [выше](#проверка-сервиса-по-его-спецификации):

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec }' |
  curl -s -X PUT http://localhost:1080/mockserver/trafficValidate -d @-
```

```json
{
  "totalRequests" : 2,
  "passed" : 1,
  "failed" : 1,
  "allPassed" : false,
  "results" : [ {
    "method" : "GET",
    "path" : "/orders/7",
    "matchedOperation" : "GET /orders/{id}",
    "passed" : true,
    "requestErrors" : [ ],
    "responseErrors" : [ ]
  }, {
    "method" : "GET",
    "path" : "/orders/7/invoice",
    "matchedOperation" : null,
    "passed" : false,
    "requestErrors" : [ "no matching operation found for GET /orders/7/invoice" ],
    "responseErrors" : [ ]
  } ]
}
```

Тело принимает один `spec`, читаемый так же, как для контрактного теста; спецификация, получаемая по URL, подчиняется той же
политике перенаправления. В Java `mockServer.trafficValidate(spec)` возвращает тот же `ContractReport`.

## Проверять каждый запрос по мере поступления

Две конечные точки выше работают пакетно. Чтобы проверять каждый запрос в момент поступления и отвечать ошибкой на тот, что
нарушает спецификацию, сопоставляйте запросы со спецификацией сопоставителем запросов OpenAPI или проверяйте проксируемый
трафик с `--validate-openapi` ([OpenAPI и WSDL](../../../guide/openapi.md)).

## Контракты от потребителей: Pact

Когда контракт пишет потребитель в виде файла Pact, сервер работает по нему:

| Конечная точка | Что делает |
| --- | --- |
| `PUT /mockserver/pact` | записывает контракт из ваших ожиданий (`200`) |
| `PUT /mockserver/pact/verify` | сверяет ваши ожидания с контрактом (`202`, когда они его соблюдают, `406` с причинами, когда нет, `400` для тела, не являющегося контрактом) |
| `PUT /mockserver/pact/import` | превращает контракт в ожидания (`201` с ними, `400` для тела, которое не удаётся прочитать, с сообщением в виде текста) |

Команда потребителя экспортирует контракт после того, как её тесты проходят, и публикует его в Pact Broker; команда
провайдера проверяет по нему свой сервис или свои имитации; а команда, получившая контракт провайдера, импортирует его,
чтобы заглушить этого провайдера. Страница [Pact](../../../guide/pact.md) разбирает каждый шаг, с правилами сопоставления, состояниями
провайдера и тем, что экспортируется.

## Куда дальше

| Чтобы | Читайте |
| --- | --- |
| экспортировать, проверять и импортировать контракты Pact | [Pact](../../../guide/pact.md) |
| найти, где настоящий сервис разошёлся с вашими имитациями | [Обнаружение расхождений](../../../guide/drift-detection.md) |
| имитировать сервис по его спецификации OpenAPI | [OpenAPI и WSDL](../../../guide/openapi.md) |
| все конечные точки сервера | [Справочник API](api.md) |
