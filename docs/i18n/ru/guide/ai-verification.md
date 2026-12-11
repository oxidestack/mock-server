# Проверка контрактов с помощью ИИ

<!-- languages:begin -->
[English](../../../guide/ai-verification.md) · **Русский** · [中文](../../zh/guide/ai-verification.md) · [Español](../../es/guide/ai-verification.md)
<!-- languages:end -->
<!-- translation of docs/guide/ai-verification.md: 9000a84bf471 -->

У вас есть контракт OpenAPI, сервис и ассистент, который пишет или меняет этот сервис. Три MCP-инструмента сервера
сообщают ассистенту, с доказательствами, соблюдает ли сервис контракт: один проверяет трафик, который сервер уже
записал, второй отправляет сервису корректный запрос для каждой операции, третий отправляет сломанные. Ассистент может
запускать их после каждого изменения, как вы запускали бы тесты.

```mermaid
flowchart TD
    accTitle: Три проверки сервиса по его контракту OpenAPI
    S[Контракт OpenAPI] --> P[verify_traffic_against_openapi]
    S --> C[run_contract_test]
    S --> R[run_resiliency_test]
    P -->|проверяет| T[трафик, записанный сервером]
    C -->|отправляет корректные запросы| U[работающий сервис]
    R -->|отправляет некорректные запросы| U
```

| Проверка | Инструмент | Отправляет запросы? | Отвечает на вопрос |
| --- | --- | --- | --- |
| Записанный трафик | [`verify_traffic_against_openapi`](../../../guide/mcp-tools.md#verify_traffic_against_openapi) | нет | соблюдали ли контракт запросы и ответы, прошедшие через сервер? |
| Контрактный тест | [`run_contract_test`](../../../guide/mcp-tools.md#run_contract_test) | один корректный запрос на операцию | отвечает ли сервис на корректный запрос так, как сказано в контракте? |
| Тест устойчивости | [`run_resiliency_test`](../../../guide/mcp-tools.md#run_resiliency_test) | несколько некорректных запросов на операцию | отклоняет ли сервис плохой ввод кодом 4xx? |

## Контракт

Примеры проверяют сервис складских запасов по такому контракту: прочитать уровень запасов товара и зарезервировать его
количество от 1 до 10.

```yaml
openapi: 3.0.3
info:
  title: Inventory
  version: 1.0.0
paths:
  /inventory/{sku}:
    get:
      operationId: getStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      responses:
        "200":
          description: The stock level
          content:
            application/json:
              schema:
                type: object
                required: [sku, inStock]
                properties:
                  sku: { type: string }
                  inStock: { type: integer, minimum: 0 }
              example: { sku: "42", inStock: 3 }
        "404":
          description: Unknown item
  /inventory/{sku}/reservations:
    post:
      operationId: reserveStock
      parameters:
        - { name: sku, in: path, required: true, schema: { type: string }, example: "42" }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [quantity]
              properties:
                quantity: { type: integer, minimum: 1, maximum: 10 }
            example: { quantity: 2 }
      responses:
        "201":
          description: Reserved
          content:
            application/json:
              schema:
                type: object
                required: [reservationId]
                properties:
                  reservationId: { type: string }
              example: { reservationId: r-1 }
        "400":
          description: Invalid quantity
```

Каждый инструмент принимает контракт как `specUrlOrPayload`: URL, путь к файлу, который может прочитать сервер, или
сам контракт в виде текста JSON либо YAML. Путь читает сервер, поэтому, если он работает в контейнере, файл должен быть
внутри контейнера; ассистент всегда может передать вместо этого текст. В примерах ниже контракт сохранён как
`/specs/inventory.yaml`.

## Проверка записанного трафика

Если ваши тесты или приложение уже отправляют запросы через сервер, через ожидание пересылки или прокси, сервер хранит
каждый запрос вместе с полученным ответом. Спросите:

> Проверь, что трафик, записанный mock-server, соблюдает контракт из /specs/inventory.yaml.

Ассистент вызывает `verify_traffic_against_openapi`. Каждая записанная пара сопоставляется с операцией контракта, а её
запрос и ответ проверяются по этой операции:

```json
{
  "status": "non_conformant",
  "totalPairs": 3,
  "passed": 1,
  "failed": 2,
  "results": [
    {
      "method": "GET",
      "path": "/inventory/42",
      "matchedOperation": "GET /inventory/{sku}",
      "passed": true
    },
    {
      "method": "POST",
      "path": "/inventory/42/reservations",
      "matchedOperation": "POST /inventory/{sku}/reservations",
      "passed": false,
      "requestErrors": ["request body validation error: 1 error:\n - $.quantity: must have a maximum value of 10"],
      "responseErrors": ["response status code 404 not defined in OpenAPI spec for operation reserveStock - defined response status codes are 201, 400"]
    }
  ]
}
```

(Сокращено до двух результатов из трёх.) Для неудавшейся пары перечислено, что не так с запросом (`requestErrors`) и с
ответом (`responseErrors`); сторона без замечаний опускается. Здесь тестируемый код попросил зарезервировать 20, что
контракт запрещает, и получил статус, которого в контракте нет. `status` равен `conformant`, когда проходят все пары.
`method` и `path` сужают проверку до части трафика:

```json
{ "specUrlOrPayload": "/specs/inventory.yaml", "method": "POST", "path": "/inventory/42/reservations" }
```

Эта проверка ловит обе стороны: ваш код, отправляющий запросы, которые контракт не допускает, и настоящий сервис (когда
сервер пересылает ему запросы), отвечающий так, как контракт не допускает.

## Тест работающего сервиса

Вы только что изменили сервис, который слушает `localhost:8080`. Спросите:

> Запусти контрактный тест моего сервиса на localhost:8080 по /specs/inventory.yaml.

`run_contract_test` строит по одному запросу на операцию из примеров контракта, его значений по умолчанию или значений,
сгенерированных по схемам: параметры пути и запроса, обязательные заголовки, тело. Он отправляет каждый запрос сервису
и проверяет ответ по операции: статус, схему тела и обязательные заголовки.

```json
{
  "status": "failures_detected",
  "totalOperations": 2,
  "passed": 1,
  "failed": 1,
  "results": [
    {
      "operationId": "getStock",
      "method": "GET",
      "path": "/inventory/{sku}",
      "statusCode": 200,
      "passed": false,
      "validationErrors": ["response body validation error: 1 error:\n - $.inStock: is missing but it is required"]
    },
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "statusCode": 201,
      "passed": true
    }
  ]
}
```

Сервис вернул уровень запасов в поле, которого контракт не называет. `status` становится `all_passed`, когда проходят
все операции; `operationId` ограничивает тест одной операцией. На ответ на каждый запрос отводится 10 секунд.

Если сначала написан контракт, это служит ограждением для ассистента, который его реализует: он запускает контрактный
тест после каждого изменения и разбирается с операциями, которые всё ещё не проходят.

## Тест обработки плохого ввода

Спросите:

> Запусти тест устойчивости reserveStock на localhost:8080 по /specs/inventory.yaml.

`run_resiliency_test` берёт тот же корректный запрос и ломает его всеми способами, какие допускает контракт:

| Искажение | Что отправляется |
| --- | --- |
| `OMIT_REQUIRED_PATH_PARAM`, `OMIT_REQUIRED_QUERY_PARAM` | запрос без обязательного параметра |
| `OMIT_REQUIRED_BODY_FIELD` | тело без обязательного поля |
| `TYPE_VIOLATION` | поле неверного типа, например строка вместо целого числа |
| `NUMERIC_BOUNDARY_VIOLATION` | на единицу ниже `minimum` и на единицу выше `maximum`, где схема их задаёт |
| `STRING_LENGTH_BOUNDARY_VIOLATION` | на один символ короче `minLength` и на один длиннее `maxLength`, где схема их задаёт |
| `OVERSIZED_STRING_FIELD` | 10 000 символов в строковом поле без `maxLength` |
| `MALFORMED_JSON_BODY` | тело, не являющееся JSON |

Ответ из диапазона 4xx считается `HANDLED`: сервис отклонил ввод. Всё остальное, 2xx, 5xx, отсутствие ответа в течение
5 секунд или разорванное соединение, считается `UNEXPECTED`. Этот сервис принимает любое резервирование:

```json
{
  "status": "failures_detected",
  "totalMutations": 6,
  "handled": 1,
  "unexpected": 5,
  "operationSummaries": [
    { "operationId": "reserveStock", "method": "POST", "path": "/inventory/{sku}/reservations", "handled": 1, "unexpected": 5 }
  ],
  "results": [
    {
      "operationId": "reserveStock",
      "method": "POST",
      "path": "/inventory/{sku}/reservations",
      "mutationType": "NUMERIC_BOUNDARY_VIOLATION",
      "mutationDescription": "numeric boundary violation on field 'quantity' (maximum+1 = 11)",
      "statusCode": 201,
      "classification": "UNEXPECTED"
    }
  ]
}
```

(Сокращено до одного результата из шести.) Резервирование 11 следовало отклонить кодом `400`, а его приняли. `status`
равен `all_handled`, когда обработаны все искажения. Негативные тесты вручную писать не нужно: контракт сам говорит, что
недопустимо.

## Как не оставить конечную точку небезопасной

`run_contract_test` и `run_resiliency_test` отправляют запросы по любому переданному им адресу, и `run_mcp_contract_test`
тоже. В этом их назначение, но из этого следует, что тот, кто может обратиться к конечной точке MCP, может заставить
сервер отправлять запросы на любой доступный ему хост. Если сервер доступен не только с вашей машины:

- включите [аутентификацию control plane](../../../guide/control-plane-auth.md) (JWT, mTLS или OIDC), которой конечная точка MCP
  требует так же, как REST API;
- держите порт control plane за межсетевым экраном или сетевой политикой;
- задайте [`forwardProxyBlockPrivateNetworks`](configuration.md), и эти инструменты не будут ничего отправлять на
  адреса loopback, частных сетей и метаданных облака: вызов вернёт ошибку с названием заблокированного адреса.

Каждый запуск записывается в журнал на уровне `INFO` с указанием цели, так что неожиданный исходящий трафик виден в
журнале сервера:

```text
MCP run_contract_test sending requests to external target:http://localhost:8080
```

## Без ассистента

Те же проверки можно запускать из REST API и из CI: конечные точки описаны в разделе
[Контрактное тестирование](../../../guide/contract-testing.md), а имитация сервиса по его контракту — в разделе
[OpenAPI и WSDL](../../../guide/openapi.md).
