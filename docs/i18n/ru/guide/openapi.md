# OpenAPI

<!-- languages:begin -->
[English](../../../guide/openapi.md) · **Русский** · [中文](../../zh/guide/openapi.md) · [Español](../../es/guide/openapi.md)
<!-- languages:end -->
<!-- translation of docs/guide/openapi.md: 2ffb516d804a -->

Если сервис описан спецификацией OpenAPI, писать его ожидания не нужно: передайте серверу спецификацию, и он создаст по
одному ожиданию на операцию, отвечая примерами из спецификации или значениями, сгенерированными по её схемам. Эта же
спецификация затем может проверять то, что отправляет ваш код, и тестировать, соблюдает ли её настоящий сервис. WSDL
SOAP-сервиса даёт такой же старт для SOAP.

```mermaid
flowchart TD
    accTitle: Что mock-server делает со спецификацией OpenAPI
    S[orders.yaml] --> E[PUT /mockserver/openapi: одно ожидание на операцию]
    S --> V[Сопоставитель запросов: проверка, получение, очистка по операции]
    S --> C[PUT /mockserver/contractTest: тест работающего сервиса]
    E --> A[GET /orders/1001 отвечает примером]
```

В примерах используется спецификация небольшого сервиса заказов. В ней две операции: `getOrder` с двумя именованными
примерами и `createOrder` без примеров.

## Имитация сервиса по его спецификации

Сохраните спецификацию как `orders.yaml` и отправьте её в `PUT /mockserver/openapi` как `specUrlOrPayload`:

<!-- tabs -->

**Java**

```java
import static org.mockserver.mock.OpenAPIExpectation.openAPIExpectation;

import java.nio.file.Files;
import java.nio.file.Path;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer.upsert(openAPIExpectation(Files.readString(Path.of("orders.yaml"))));
```

**JavaScript**

```javascript
const fs = require('fs');
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.openAPIExpectation({ specUrlOrPayload: fs.readFileSync('orders.yaml', 'utf8') });
```

**Python**

```python
from pathlib import Path

from mockserver import MockServerClient, OpenAPIExpectation

mock_server = MockServerClient("localhost", 1080)

mock_server.open_api_expectation(OpenAPIExpectation(spec_url_or_payload=Path("orders.yaml").read_text()))
```

**REST API**

```bash status=201
cat > orders.yaml <<'EOF'
openapi: 3.0.3
info:
  title: Orders
  version: "1.0"
paths:
  /orders/{orderId}:
    get:
      operationId: getOrder
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        "200":
          description: the order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
              examples:
                pending: { value: { id: "1001", status: PENDING } }
                shipped: { value: { id: "1001", status: SHIPPED } }
        "404":
          description: no such order
  /orders:
    post:
      operationId: createOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer]
              properties:
                customer: { type: string }
      responses:
        "201":
          description: the new order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
components:
  schemas:
    Order:
      type: object
      required: [id, status]
      properties:
        id: { type: string }
        status: { type: string, enum: [PENDING, PAID, SHIPPED] }
EOF
jq -n --rawfile spec orders.yaml '{ specUrlOrPayload: $spec }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

<!-- /tabs -->

Сервер отвечает `201 Created` и двумя созданными ожиданиями. Теперь каждый заказ получает первый пример:

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "PENDING"
}
```

У `createOrder` примера нет, поэтому его тело генерируется по схеме: заполнитель для каждой строки, первое значение enum,
`0` для числа:

```bash
curl -s -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"customer": "c-1001"}'; echo
```

```text
{
  "id" : "some_string_value",
  "status" : "PENDING"
}
```

Каждое ожидание сопоставляется по самой операции, поэтому запрос, который спецификация не допускает, не совпадает. Новый
заказ без обязательного `customer` получает `404`:

```bash status=404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"items": []}'
```

### Откуда берётся спецификация

`specUrlOrPayload` принимает спецификацию в YAML или JSON в любой из таких форм:

| Форма | Пример |
| --- | --- |
| сам текст, YAML или JSON, строкой | `"openapi: 3.0.3\ninfo: ..."` |
| объект JSON | `{"openapi": "3.0.3", "info": {...}}` |
| URL `http` или `https`, с суффиксом `.yaml` или `.json` или без него | `https://api.example.com/v3/api-docs` |
| URL файла или путь на машине сервера | `file:/specs/orders.yaml`, `/specs/orders.yaml` |
| расположение в class path, в корнях `mockServer.classPath` | `specs/orders.yaml` |

URL или путь читает сервер, а не клиент: в контейнере файл должен быть в него смонтирован. Расположение в class path
ищется в свойстве запуска `mockServer.classPath` (`MOCK_SERVER_CLASS_PATH`), по порядку в каталогах и jar-файлах, затем в
файловой системе ([Конфигурация](configuration.md)).

Читаются OpenAPI 3.0 и 3.1, причём 3.1 со своими конструкциями: соседи `$ref`, `type` как список
(`type: [string, "null"]`) и `webhooks` верхнего уровня.

## Выбор ответа для каждой операции

`operationsAndResponses` говорит, какие операции имитировать и с каким ответом. Её ключи — `operationId`; значение —
код статуса (`"200"`, `"404"`, `"default"`) или объект с `statusCode` и `exampleName`, которым нужно ответить. Операции,
которые она не называет, пропускаются. Чтобы отвечать на каждый заказ примером `shipped`:

```bash status=201
jq -n --rawfile spec orders.yaml \
  '{ specUrlOrPayload: $spec, operationsAndResponses: { getOrder: { statusCode: "200", exampleName: "shipped" } } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/openapi --data-binary @-
```

```bash
curl -s http://localhost:1080/orders/1001; echo
```

```text
{
  "id" : "1001",
  "status" : "SHIPPED"
}
```

Этот импорт заменил первый, поэтому `createOrder` больше не имитируется
([Повторный импорт](#повторный-импорт-при-изменении-спецификации)). С `"getOrder": "404"` любой заказ был бы неизвестен.

Без `operationsAndResponses` имитируется каждая операция, каждая с первым ответом в спецификации и первым примером этого
ответа. Заголовки ответа тоже генерируются по их схемам.

В Java: `openAPIExpectation(spec, Map.of("getOrder", "404"))` или `.withOperationsAndResponses(map)`; в Python:
`OpenAPIExpectation(spec_url_or_payload=..., operations_and_responses={...})`; в JavaScript — поле
`operationsAndResponses`.

`contextPathPrefix` (`withContextPathPrefix` в Java) отдаёт операции под префиксом: с `/api/v1` `getOrder` отвечает на
`GET /api/v1/orders/1001`.

## Повторный импорт при изменении спецификации

Повторный импорт ранее импортированной спецификации, с того же URL или из того же файла, обновляет её ожидания вместо
добавления копий, так что сборка может импортировать её при каждом запуске:

- операции, которые остались в спецификации, обновляются новым ответом;
- новые операции добавляются;
- операции, которых больше нет или которые больше не выбраны `operationsAndResponses`, удаляются;
- все остальные ожидания не затрагиваются.

`id` каждого сгенерированного ожидания — `openapi:<spec>:<operationId>`, где `<spec>` — название спецификации в нижнем
регистре (символы, кроме букв и цифр, заменены на `_`), `_` и 16 шестнадцатеричных цифр SHA-256 спецификации в том виде,
как она передана: её URL или путь либо отправленный текст. `getOrder` с этой страницы — это
`openapi:orders_6143d3e892dfd0f2:getOrder`. Поэтому спецификация, отправленная текстом, у которой текст меняется, — это
новая спецификация, и её ожидания добавляются рядом со старыми; чтобы обновлять на месте, отправляйте её по URL или из
файла.

## Когда в спецификации есть проблемы

Спецификация, которую нельзя прочитать (синтаксическая ошибка YAML или JSON либо несуществующие URL, файл или
расположение в class path), отклоняется с `400`, где сказано, в чём дело:

```text
Unable to load API spec, 1 problem found:

  syntax error (1):
    - line 3, column 1: while scanning for the next token
      found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
       in 'reader', line 3, column 1:
          	title: x
          ^
      hint: YAML does not allow tabs for indentation: replace each tab with spaces
```

Спецификация, которая читается, но нарушает правила OpenAPI (неразрешённый `$ref`, значение неверного типа, пропущенное
обязательное поле, повторяющийся `operationId` или путь без начального `/`), всё равно загружается. Сервер записывает её
проблемы в журнал как `WARN`, а в `201` есть заголовок `x-mockserver-openapi-load-problems` с их числом. Добавьте
`includeLoadProblems=true`, чтобы получить их: тогда тело — `{"expectations": [...], "loadProblems": [...]}`.

```bash status=201
sed 's|#/components/schemas/Order|#/components/schemas/Ordr|' orders.yaml > broken.yaml
jq -n --rawfile spec broken.yaml '{ specUrlOrPayload: $spec }' \
  | curl -s -X PUT "http://localhost:1080/mockserver/openapi?includeLoadProblems=true" --data-binary @- \
  | jq '.loadProblems[0]'
```

```text
{
  "specIndex": 0,
  "kind": "REF",
  "kindLabel": "unresolved or mistyped $ref",
  "location": "#/paths/~1orders~1{orderId}/get/responses/200/content/application~1json/schema/$ref",
  "description": "$ref target #/components/schemas/Ordr does not exist",
  "hint": "check that the $ref target exists (names are case-sensitive) and that any referenced file can be read"
}
```

`location` — это указатель JSON в спецификацию, где `~1` означает `/`, а `~0` — `~`; он называет ближайший объект,
о котором сообщает разборщик. `specIndex` нумерует спецификации в запросе с `0`. Проверяются не все правила: опечатка в
типе, например `type: strin`, не сообщается. Импорт OpenAPI в [дашборде](dashboard.md) перечисляет те же проблемы, а
инструмент MCP `create_expectation_from_openapi` возвращает в `loadProblems` не более 50 из них, а `loadProblemsNotShown`
считает остальные.

## Проверка запросов по спецификации

Операция спецификации — это сопоставитель запросов везде, где он допустим: в ожидании, проверке, получении или очистке.
Так проверяется, что тестируемый код создал хотя бы один заказ в том виде, как запрос определяет спецификация:

```bash status=202
jq -n --rawfile spec orders.yaml \
  '{ httpRequest: { specUrlOrPayload: $spec, operationId: "createOrder" }, times: { atLeast: 1 } }' \
  | curl -i -X PUT http://localhost:1080/mockserver/verify --data-binary @-
```

Без `operationId` сопоставитель принимает запрос любой операции. В разделе [Создание
ожиданий](../../../guide/request-matchers.md) сопоставитель показан во всех клиентах, а [Проверка](../../../guide/verification.md) описывает проверки.

## Тестирование работающего сервиса по спецификации

`PUT /mockserver/contractTest` превращает спецификацию в тесты настоящего сервиса: для каждой операции он строит запрос
из примеров спецификации, отправляет его на `baseUrl` и проверяет ответ по спецификации. Здесь сервис — сам сервер,
имитирующий по той же спецификации, так что каждая операция проходит:

```bash
jq -n --rawfile spec orders.yaml '{ spec: $spec, baseUrl: "http://localhost:1080" }' \
  | curl -s -X PUT http://localhost:1080/mockserver/contractTest --data-binary @-
```

```text
{
  "baseUrl" : "http://localhost:1080",
  "totalOperations" : 2,
  "passed" : 2,
  "failed" : 0,
  "allPassed" : true,
  "results" : [ {
    "operationId" : "getOrder",
    "method" : "GET",
    "path" : "/orders/{orderId}",
    "statusCodeReceived" : 200,
    "passed" : true,
    "validationErrors" : [ ]
  }, {
    "operationId" : "createOrder",
    "method" : "POST",
    "path" : "/orders",
    "statusCodeReceived" : 201,
    "passed" : true,
    "validationErrors" : [ ]
  } ]
}
```

Тело принимает `spec` (или `specUrlOrPayload`), `baseUrl`, путь которого, если он есть, предшествует пути каждой
операции, и, по желанию, `operationId`, чтобы проверить одну операцию. Провалившаяся операция перечисляет причины в
`validationErrors`, например `response body validation error: 1 error: - $: array found, object expected`. На цель
распространяется `forwardProxyBlockPrivateNetworks`, как и на пересылки ([Конфигурация](configuration.md)). В Java отчёт
возвращает `mockServer.contractTest(spec, baseUrl)`. Подробнее — в [Контрактном тестировании](contract-testing.md).

## Отправка обратных вызовов, определённых спецификацией

Операция с `callbacks` получает действие после ответа, которое отправляет каждый запрос обратного вызова, когда ответ
уже ушёл, с телом, сгенерированным по схеме обратного вызова. URL обратного вызова — это runtime-выражение, которое
разрешается по запросу, например `{$request.body#/callbackUrl}`
([Действия до и после](before-and-after-actions.md)):

```yaml
paths:
  /orders:
    post:
      operationId: createOrder
      # requestBody и responses как выше, со свойством callbackUrl
      callbacks:
        orderShipped:
          "{$request.body#/callbackUrl}":
            post:
              requestBody:
                content:
                  application/json:
                    schema:
                      type: object
                      properties:
                        event: { type: string }
              responses:
                "200":
                  description: received
```

На новый заказ, отправленный с `"callbackUrl": "http://localhost:8080/hooks/orders"`, отвечают `201`, и следом идёт
`POST /hooks/orders` с `{"event": "some_string_value"}`. Выражения по ответу (`{$response.body#/...}`) не
разрешаются: обратный вызов строится по запросу. Обратные вызовы создаются при любой загрузке спецификации, в том числе
при запуске.

## Генерация одного тела ответа по схеме

Для одного ответа с правдоподобным телом целая спецификация избыточна: `generateFromSchema` в ответе принимает схему JSON
строкой, и сервер на каждый запрос генерирует подходящее под неё тело:

```bash status=201,200
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": { "path": "/customers/c-1001" },
  "httpResponse": {
    "generateFromSchema": "{\"type\": \"object\", \"required\": [\"id\", \"tier\"], \"properties\": {\"id\": {\"type\": \"string\"}, \"tier\": {\"type\": \"string\", \"enum\": [\"GOLD\", \"SILVER\"]}, \"orders\": {\"type\": \"array\", \"items\": {\"type\": \"integer\"}}}}"
  }
}'
curl -i http://localhost:1080/customers/c-1001
```

```text
{"id":"some_string_value","tier":"GOLD","orders":[0]}
```

Генератор учитывает `type`, `required`, `enum`, `default`, массивы и вложенные объекты, читая их по правилам OpenAPI 3.0:
ключевые слова, которых в 3.0 нет, например `const`, могут игнорироваться, с записью уровня `DEBUG` в журнале. `body` в
ответе важнее схемы; схема, которую нельзя прочитать, оставляет тело пустым и попадает в журнал. В Java —
`withGenerateFromSchema(schema)`; в Python — `with_generate_from_schema`; в JavaScript — поле.

## Имитация SOAP-сервиса по его WSDL

`PUT /mockserver/wsdl` принимает документ WSDL 1.1 как XML и создаёт одно ожидание на операцию каждого порта. Каждое
сопоставляет `POST` на путь из `soap:address` (или `soap12:address`) порта и отличается от остальных операций заголовком
`SOAPAction` (SOAP 1.1), `action` в `Content-Type` (SOAP 1.2) или, если действие не объявлено, именем элемента операции в
теле. Каждое отвечает `200` с конвертом, содержащим пустой `<OperationResponse/>` в целевом пространстве имён:

```bash status=201,200
cat > stock.wsdl <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://example.com/stock" targetNamespace="http://example.com/stock" name="StockService">
  <message name="GetStockRequest"/>
  <message name="GetStockResponse"/>
  <portType name="StockPortType">
    <operation name="GetStock">
      <input message="tns:GetStockRequest"/>
      <output message="tns:GetStockResponse"/>
    </operation>
  </portType>
  <binding name="StockBinding" type="tns:StockPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetStock">
      <soap:operation soapAction="http://example.com/stock/GetStock"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="StockService">
    <port name="StockPort" binding="tns:StockBinding">
      <soap:address location="http://legacy.example.com/soap/stock"/>
    </port>
  </service>
</definitions>
EOF
curl -i -X PUT http://localhost:1080/mockserver/wsdl -H 'Content-Type: text/xml' --data-binary @stock.wsdl
curl -i -X POST http://localhost:1080/soap/stock -H 'Content-Type: text/xml' \
  -H 'SOAPAction: "http://example.com/stock/GetStock"' -d '<soapenv:Envelope/>'
```

```text
<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <GetStockResponse xmlns="http://example.com/stock"/>
  </soapenv:Body>
</soapenv:Envelope>
```

`id` ожидания — `<service>.<operation>` (`StockService.GetStock`); замените его ответ своим через
`PUT /mockserver/expectation` с этим `id`. WSDL разбирается с отклонением DOCTYPE и внешних сущностей. Вызов клиентов —
`wsdlExpectation(wsdl)` в Java и JavaScript, `wsdl_expectation(wsdl)` в Python. WSDL не является сопоставителем запросов,
и контрактного теста для него нет.

## Справочник

| Запрос | Тело | Ответ |
| --- | --- | --- |
| `PUT /mockserver/openapi` | `{"specUrlOrPayload", "operationsAndResponses"?, "contextPathPrefix"?}` или их список | `201` с ожиданиями; с `includeLoadProblems=true` — `{"expectations", "loadProblems"}` |
| `PUT /mockserver/contractTest` | `{"spec", "baseUrl", "operationId"?}` | `200` с отчётом |
| `PUT /mockserver/wsdl` | WSDL как XML | `201` с ожиданиями |

| Поле | Значение |
| --- | --- |
| `specUrlOrPayload` | спецификация: текст, объект JSON, URL, путь или расположение в class path |
| `operationsAndResponses` | `operationId` → код статуса или `{"statusCode", "exampleName"}`; только эти операции |
| `contextPathPrefix` | префикс пути для каждой операции |
| `operationId` | в сопоставителе запросов: единственная операция для сопоставления |

О загрузке спецификаций при запуске и их перезагрузке при изменении см.
[Инициализация ожиданий](initializing-expectations.md).

## Что читать дальше

| Чтобы | Читайте |
| --- | --- |
| сопоставлять запросы по операции во всех клиентах | [Создание ожиданий](../../../guide/request-matchers.md) |
| проверить запросы, отправленные вашим кодом | [Проверка](../../../guide/verification.md) |
| проверять проксируемый трафик по спецификации | [Контрактное тестирование](contract-testing.md) |
| создавать ожидания из файлов HAR, Postman или Pact | [Импорт ожиданий](importing-expectations.md) |
