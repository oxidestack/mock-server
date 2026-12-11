# Сопоставление тела запроса

<!-- languages:begin -->
[English](../../../guide/body-matchers.md) · **Русский** · [中文](../../zh/guide/body-matchers.md) · [Español](../../es/guide/body-matchers.md)
<!-- languages:end -->
<!-- translation of docs/guide/body-matchers.md: 33632491d9ff -->

Поле `body` сопоставителя запроса проверяет то, что несёт запрос: текст, JSON, XML, форму, загрузку файла, двоичные
данные или запрос GraphQL. На этой странице показан каждый вид сопоставителя тела, а затем то, как сервер читает тела до
сопоставления. Остальные поля сопоставителя описаны в разделе [Сопоставители запросов](../../../guide/request-matchers.md).

Примеры имитируют сервис заказов: тестируемый код оформляет заказ на товар 42 запросом `POST /orders` с JSON-телом
`{"sku": "42", "qty": 2}`.

## Сопоставление JSON-тела

Сопоставитель JSON-тела сравнивает тело запроса как JSON, а не как текст: пробелы и порядок полей не важны. По умолчанию
он мягкий (`ONLY_MATCHING_FIELDS`): запрос может содержать поля, которых сопоставитель не называет.

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.JsonBody.json;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("POST")
            .withPath("/orders")
            .withBody(json("{\"sku\": \"42\", \"qty\": 2}"))
    )
    .respond(response().withStatusCode(201).withBody("{\"orderId\": \"o-1001\"}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'POST',
    path: '/orders',
    body: { type: 'JSON', json: { sku: '42', qty: 2 } },
  })
  .respond({ statusCode: 201, body: '{"orderId": "o-1001"}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse, Body

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="POST", path="/orders", body=Body.json({"sku": "42", "qty": 2}))
).respond(
    HttpResponse(status_code=201, body='{"orderId": "o-1001"}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "qty": 2 } }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1001\"}" }
}'
```

<!-- /tabs -->

Заказ с лишним полем подходит; заказ на другой товар — нет:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"qty": 2, "sku": "42", "note": "gift"}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "7", "qty": 2}'
```

> [!IMPORTANT]
> Отправляйте JSON с типом содержимого JSON или вовсе без него. `curl -d` помечает своё тело как
> `application/x-www-form-urlencoded`, а тело, помеченное как форма, читается как форма, поэтому сопоставитель JSON ему не
> подходит.

В REST API `body`, являющийся JSON-объектом без `type`, — тоже мягкий сопоставитель JSON: `"body": { "sku": "42" }`.
`body`, являющийся строкой, `"body": "{\"sku\": \"42\"}"`, — это [текстовый сопоставитель](#сопоставление-текста): он
сравнивает символы, и `{"sku": "42"}` не совпадает с `{"sku":"42"}`. В Java `withBody("...")` — это текст, а
`withBody(json("..."))` — JSON.

### Строго или мягко: `matchType`

| `matchType` | Объекты | Массивы |
| --- | --- | --- |
| `ONLY_MATCHING_FIELDS` (по умолчанию) | в запросе могут быть поля, которых сопоставитель не называет | каждый элемент массива сопоставителя должен совпасть с элементом массива запроса, в любом порядке; в массиве запроса может быть больше элементов |
| `STRICT` | те же поля, не больше | те же элементы в том же порядке |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": { "sku": "42", "qty": 2, "lines": [{ "sku": "42" }] },
      "matchType": "STRICT"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

### Заполнители для неизвестных значений

Значение в JSON сопоставителя может быть заполнителем вместо литерала:

| Заполнитель | Совпадает с |
| --- | --- |
| `${json-unit.ignore-element}` | любым значением или отсутствием поля |
| `${json-unit.any-string}` | любой строкой |
| `${json-unit.any-number}` | любым числом |
| `${json-unit.any-boolean}` | `true` или `false` |
| `${json-unit.regex}[A-Z]{3}` | строкой, подходящей под следующее за ним регулярное выражение |

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "JSON",
      "json": {
        "sku": "42",
        "qty": "${json-unit.any-number}",
        "customerId": "${json-unit.any-string}",
        "giftWrap": "${json-unit.ignore-element}",
        "currency": "${json-unit.regex}[A-Z]{3}"
      }
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Заполнитель `${json-unit.matches:name}` называет пользовательский класс сопоставителя, который этот сервер загрузить не
может: он никогда не совпадает. Используйте вместо него заполнитель с регулярным выражением или
[JSON Schema](#сопоставление-с-json-schema).

### Числа в разной записи

По умолчанию `12` и `12.0` — разные значения. С `"matchNumbersAsStrings": true` числа сравниваются по значению, так что
`12`, `12.0` и `12.00` равны; это помогает, когда тестируемый код сериализует числа по-своему:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON", "json": { "sku": "42", "price": 12 }, "matchNumbersAsStrings": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

## Сопоставление с JSON Schema

Сопоставитель `JSON_SCHEMA` подходит телу, которое принимает схема: используйте его, чтобы принимать любой корректный
заказ, а не один конкретный. Схема — это JSON-объект или строка, содержащая его.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": {
      "type": "JSON_SCHEMA",
      "jsonSchema": {
        "type": "object",
        "required": ["sku", "qty"],
        "properties": {
          "sku": { "type": "string", "pattern": "^[0-9]+$" },
          "qty": { "type": "integer", "minimum": 1 }
        }
      }
    }
  },
  "httpResponse": { "statusCode": 201, "body": "{\"orderId\": \"o-1002\"}" }
}'
```

Заказ без единого товара нарушает схему:

```bash status=201,404
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 5}'
curl -i -X POST http://localhost:1080/orders -H 'Content-Type: application/json' -d '{"sku": "9", "qty": 0}'
```

## Сопоставление части JSON-тела: JsonPath

Сопоставитель `JSON_PATH` подходит, когда его выражение выбирает что-либо в теле. Этот находит заказы со строкой больше
десяти единиц, что бы ещё в них ни было:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.lines[?(@.qty > 10)]" }
  },
  "httpResponse": { "statusCode": 202, "body": "{\"status\": \"needs approval\"}" }
}
```

## Сравнение даты в теле

Сопоставитель `JSON_PATH` или `XPATH` с полем `dateTime` сравнивает выбранное выражением как дату и время, с
сравнениями `before`, `after` и `equalToDateTime` и необязательными полями
[значений даты и времени](../../../guide/request-matchers.md). Этот находит заказы, у которых `deliverBy` лежит в будущем:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "JSON_PATH", "jsonPath": "$.deliverBy", "dateTime": { "after": "now" } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

- **JsonPath**: достаточно одного выбранного значения, которое сравнивается как задано (`$.lines[*].deliverBy` может
  выбрать несколько). Строка читается как дата и время в том виде, как записана, целое число — как секунды или
  миллисекунды от эпохи; любое другое значение датой и временем не является.
- **XPath**: выражение должно выбирать узлы, элемент (`/order/deliverBy`) или атрибут (`/order/@deliverBy`), и текст
  одного из них должен сравниваться как задано. Выражение, возвращающее строку или число, например
  `string(/order/deliverBy)`, никогда не совпадает.

Тело без выбранного значения или с значением, не являющимся датой и временем, не совпадает, даже при `"not": true`
внутри `dateTime`. Чтобы подходило всякое тело, не удовлетворяющее сравнению, включая тела без значения, поставьте
`"not": true` на сам сопоставитель тела.

## Сопоставление текста

Сопоставитель `STRING` сравнивает тело как текст: точно или, с `"subString": true`, как текст, который тело содержит.
Сопоставитель `REGEX` подходит телу, которому соответствует всё регулярное выражение целиком.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "STRING", "string": "express", "subString": true }
  },
  "httpResponse": { "statusCode": 201 }
}
```

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "REGEX", "regex": "sku=4[0-9]&.*" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

`contentType` у сопоставителя `STRING`, например `"text/plain; charset=utf-16"`, указывает, в какой кодировке
отправляется ожидаемый текст. То, как читается тело запроса, определяет кодировка в его собственном `Content-Type`.

### Похожий текст: `FUZZY`

Сопоставитель `FUZZY` подходит телу, достаточно похожему на ожидаемый текст, по нормализованной мере сходства
Джаро — Винклера от `0.0` до `1.0`. `threshold` (по умолчанию `0.8`) — наименьшее сходство, при котором есть совпадение:
`1.0` требует того же текста, `0.0` подходит ко всему. `"ignoreCase": true` сначала обрезает пробелы и приводит оба
текста к нижнему регистру. Результат зависит только от двух текстов, поэтому он одинаков при каждом запуске.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/orders/o-1001/note",
    "body": { "type": "FUZZY", "fuzzy": "leave at the back door", "threshold": 0.8 }
  },
  "httpResponse": { "statusCode": 204 }
}'
```

Опечатка всё ещё подходит; другая инструкция — нет:

```bash status=204,404
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'leave at the back dor'
curl -i -X POST http://localhost:1080/orders/o-1001/note -d 'hand to a neighbour'
```

## Сопоставление XML-тела

Сопоставитель `XML` сравнивает тело как XML: пробелы между элементами не важны. Два заполнителя заменяют неизвестные
значения: `${xmlunit.ignore}` — любое содержимое, `${xmlunit.isNumber}` — число.

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML",
      "xml": "<order><sku>42</sku><qty>${xmlunit.isNumber}</qty><note>${xmlunit.ignore}</note></order>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Сопоставитель `XPATH` подходит, когда его выражение выбирает что-либо, здесь — заказ больше десяти:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "type": "XPATH", "xpath": "/order[qty > 10]" }
  },
  "httpResponse": { "statusCode": 202 }
}
```

Сопоставитель `XML_SCHEMA` подходит телу, которое принимает XML Schema:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "XML_SCHEMA",
      "xmlSchema": "<xs:schema xmlns:xs=\"http://www.w3.org/2001/XMLSchema\"><xs:element name=\"order\"><xs:complexType><xs:sequence><xs:element name=\"sku\" type=\"xs:string\"/><xs:element name=\"qty\" type=\"xs:positiveInteger\"/></xs:sequence></xs:complexType></xs:element></xs:schema>"
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Клиент Java может прочитать схему из ресурса class path (`xmlSchemaFromResource(...)`) и отправляет её текст; другие
клиенты отправляют текст сами.

## Сопоставление формы или загрузки файла

Сопоставитель `PARAMETERS` читает тело `application/x-www-form-urlencoded` как поля и сопоставляет их так же, как
[параметры запроса](../../../guide/request-matchers.md): поля, которых он не называет, допускаются, а значения принимают те же формы.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/orders",
    "body": { "type": "PARAMETERS", "parameters": { "sku": ["42"], "qty": ["[0-9]+"] } }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Сопоставитель `MULTIPART` читает тело `multipart/form-data`, в каком браузеры отправляют загрузки, и сопоставляет части по
значениям полей (`fields`), именам файлов (`filenames`) и типам содержимого (`partContentTypes`); каждое — словарь из
имени поля в список значений, включая регулярные выражения и `!`. Части, которых он не называет, допускаются. Этот
принимает фотографию PNG товара 42 с подписью, начинающейся с `front`:

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "body": {
      "type": "MULTIPART",
      "fields": { "caption": ["front.*"] },
      "filenames": { "photo": [".*\\.png"] },
      "partContentTypes": { "photo": ["image/png"] }
    }
  },
  "httpResponse": { "statusCode": 201 }
}'
```

```bash status=201,404
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.png;type=image/png'
curl -i -X POST http://localhost:1080/inventory/42/photo -F 'caption=front view' -F 'photo=@/dev/null;filename=42.jpg;type=image/jpeg'
```

## Сопоставление двоичных данных или содержимого файла

Сопоставитель `BINARY` сравнивает байты тела, заданные в base64 в `base64Bytes`:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/inventory/42/photo",
    "headers": { "Content-Type": ["image/png"] },
    "body": { "type": "BINARY", "base64Bytes": "iVBORw0KGgo=" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Тело `FILE` в сопоставителе, `{ "type": "FILE", "filePath": "/fixtures/order.json" }`, подходит запросу, тело которого в
точности равно содержимому этого файла на диске сервера.

## Сопоставление запроса GraphQL

Сопоставитель `GRAPHQL` читает тело GraphQL поверх HTTP (JSON-объект с `query`) и сравнивает запрос, нормализовав
пробелы, переводы строк и комментарии, так что `{ item(sku: "42") { inStock } }` совпадает с тем же запросом, записанным в
несколько строк.

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/graphql",
    "body": {
      "type": "GRAPHQL",
      "query": "query Stock($sku: ID!) { item(sku: $sku) { inStock } }",
      "operationName": "Stock",
      "variablesSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}"
    }
  },
  "httpResponse": { "body": "{\"data\": {\"item\": {\"inStock\": 3}}}" }
}
```

| Поле | Что делает |
| --- | --- |
| `query` | Ожидаемый запрос; обязательно |
| `operationName` | Имя операции, текстом или регулярным выражением (`Get.*`) |
| `variablesSchema` | JSON Schema, которой должны удовлетворять `variables` запроса |
| `selectionSetMatchType` | `NORMALISED_STRING` (по умолчанию): весь запрос, нормализованный. `AST_EXACT`: тот же тип операции, имя и набор полей верхнего уровня, каковы бы ни были их аргументы и вложенные поля. `AST_SUBSET`: поля верхнего уровня сопоставителя входят в поля запроса |
| `fields` | Имена полей верхнего уровня для режимов `AST_`; читаются из `query`, если не заданы |
| `schema` | Схема GraphQL (SDL или результат интроспекции): сервер строит по ней ответ ([Ответы](../../../guide/response-actions.md)) |

Подписки по WebSocket описаны в разделе [Ответы](../../../guide/response-actions.md); о моделировании GraphQL в целом рассказывает
страница [GraphQL](../../../guide/graphql.md).

## Объединение и отрицание сопоставителей тела

`"not": true` у любого сопоставителя тела подходит телам, которым он не подходит. Этот отвечает на заказы без купона:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": { "not": true, "type": "JSON_PATH", "jsonPath": "$.coupon" }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Сопоставитель `ALL_OF` подходит, когда одному и тому же телу подходит каждый сопоставитель из `bodyAllOf`, каждый со своим
`not`:

```json expectation
{
  "httpRequest": {
    "path": "/orders",
    "body": {
      "type": "ALL_OF",
      "bodyAllOf": [
        { "type": "JSON_SCHEMA", "jsonSchema": "{\"type\": \"object\", \"required\": [\"sku\"]}" },
        { "type": "JSON_PATH", "jsonPath": "$.shipping[?(@ == 'express')]" }
      ]
    }
  },
  "httpResponse": { "statusCode": 201 }
}
```

Чтобы запрос подходил, когда подходит любое из нескольких тел, объединяйте сопоставители запросов целиком через
[`anyOf`](../../../guide/request-matchers.md).

## Как сервер читает тело

**Кодировка.** Тело с `Content-Type`, называющим `charset`, читается в этой кодировке. Тело без `Content-Type`
сохраняется ровно так, как отправлено, поэтому пересылается и проксируется байт в байт. Если его байты — корректный
UTF-8, оно читается как текст, и на нём работают все текстовые сопоставители. Иначе оно двоичное: сопоставитель `BINARY`
сравнивает его байты, текстовые сопоставители видят его декодированным как UTF-8, а записанный запрос, панель, [шаблоны
ответов](../../../guide/response-templates.md), обратные вызовы и правила WASM показывают его в base64. Чтобы такое тело читалось как
текст в другой кодировке, отправьте `Content-Type` с `charset`, например `text/plain; charset=ISO-8859-1`.

**Сжатие.** Тело, отправленное с `Content-Encoding` `gzip`, `x-gzip`, `deflate`, `x-deflate`, `snappy` или `zstd`,
распаковывается перед сопоставлением по HTTP/1.1, HTTP/2 и HTTP/3 и через HTTPS-прокси (CONNECT) и SOCKS-прокси сервера,
так что сопоставители тела видят то, что было сжато. Сопоставитель `BINARY` подходит как сжатым, так и распакованным
байтам. `snappy` принимает и сырой блочный формат, и формат с фреймами, поэтому сервер может заменить приёмник
remote-write Prometheus:

```json expectation
{
  "httpRequest": {
    "method": "POST",
    "path": "/api/v1/write",
    "headers": { "Content-Encoding": ["snappy"] }
  },
  "httpResponse": { "statusCode": 204 }
}
```

Тело со списком кодирований (`gzip, br`) или с кодированием, которое сервер не распаковывает, например `br`,
сопоставляется, записывается и пересылается так, как было отправлено. Когда сжатый запрос пересылается без изменений,
цель получает байты, отправленные клиентом; когда переопределение, шаблон или обратный вызов меняют тело, сервер сжимает
новое тело тем же `Content-Encoding` (при нескольких заголовках `Content-Encoding` — первым). Размер после распаковки
ограничен `maxRequestBodySize` ([Конфигурация](configuration.md)): более крупное тело получает `413`, кроме тела
remote-write `snappy`, которое объявляет больший размер: его соединение или поток закрывается без ответа. Пересылаемый
запрос несёт `Accept-Encoding` клиента без кодирований, которые сервер не умеет распаковывать, поэтому может всегда
прочитать ответ.

## Справочник

У каждого сопоставителя тела есть `type`, и он может иметь `"not": true`.

| `type` | Поля | Подходит |
| --- | --- | --- |
| `JSON` | `json`, `matchType`, `matchNumbersAsStrings` | телу как JSON ([выше](#сопоставление-json-тела)) |
| `JSON_SCHEMA` | `jsonSchema` | телу, которое принимает схема |
| `JSON_PATH` | `jsonPath`, `dateTime` | телу, в котором выражение что-либо выбирает |
| `STRING` | `string`, `subString`, `contentType` | тексту или тексту, который он содержит |
| `REGEX` | `regex` | тексту, которому соответствует регулярное выражение |
| `FUZZY` | `fuzzy`, `threshold`, `ignoreCase` | похожему тексту |
| `XML` | `xml` | телу как XML, с заполнителями |
| `XML_SCHEMA` | `xmlSchema` | телу, которое принимает схема |
| `XPATH` | `xpath`, `namespacePrefixes`, `dateTime` | телу, в котором выражение что-либо выбирает |
| `PARAMETERS` | `parameters` | полям формы |
| `MULTIPART` | `fields`, `filenames`, `partContentTypes` | частям тела `multipart/form-data` |
| `BINARY` | `base64Bytes` | байтам |
| `FILE` | `filePath` | содержимому файла на сервере |
| `GRAPHQL` | `query`, `operationName`, `variablesSchema`, `selectionSetMatchType`, `fields`, `schema` | запросу GraphQL |
| `ALL_OF` | `bodyAllOf` | каждому из перечисленных сопоставителей |

В Java это `json(...)`, `jsonSchema(...)`, `jsonPath(...)`, `exact(...)` и `subString(...)`, `regex(...)`, `xml(...)`,
`xmlSchema(...)`, `xpath(...)`, `params(...)`, `binary(...)`; в Python — `Body.json`, `Body.json_schema`,
`Body.json_path`, `Body.string`, `Body.regex`, `Body.xml`, `Body.xml_schema`, `Body.xpath`, `Body.parameters`,
`Body.multipart`, `Body.graphql`, `Body.all_of`. Любой клиент может отправить любой из них как JSON выше.
