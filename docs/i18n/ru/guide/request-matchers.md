# Matcher'ы запросов

<!-- languages:begin -->
[English](../../../guide/request-matchers.md) · **Русский** · [中文](../../zh/guide/request-matchers.md) · [Español](../../es/guide/request-matchers.md)
<!-- languages:end -->
<!-- translation of docs/guide/request-matchers.md: 18be2cff7776 -->

Matcher запроса, то есть `httpRequest` ожидания, определяет, на какие запросы отвечает ожидание. Эта страница охватывает всё,
кроме тела: метод и путь, параметры пути и запроса, заголовки и cookie, соединение и вызывающую сторону, способы
комбинировать matcher'ы и операции OpenAPI. У тела есть своя страница, [Сопоставление тела запроса](body-matchers.md).

Чтобы запрос подошёл, должно совпасть каждое поле matcher'а; пропущенное поле подходит под что угодно. Тот же matcher
выбирает запросы для [проверки](../../../guide/verification.md), [получения](debugging.md) и [очистки](clearing-and-resetting.md).

В примерах мокируется сервис склада из [Начала работы](../../../guide/getting-started.md): `GET /inventory/{sku}` возвращает остаток товара,
при желании для одного склада (`?warehouse=LON`).

## Сопоставление пути с параметром

Запишите изменяемую часть пути как `{name}` и укажите допустимые значения в `pathParameters`. Этот matcher отвечает на
запросы остатка для любого числового номера товара на лондонском складе:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;
import static org.mockserver.model.Parameter.param;

import org.mockserver.client.MockServerClient;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/inventory/{sku}")
            .withPathParameters(param("sku", "[0-9]+"))
            .withQueryStringParameters(param("warehouse", "LON"))
    )
    .respond(response().withBody("{\"inStock\": 3}"));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer
  .when({
    method: 'GET',
    path: '/inventory/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
    queryStringParameters: { warehouse: ['LON'] },
  })
  .respond({ body: '{"inStock": 3}' });
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpResponse

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(
        method="GET",
        path="/inventory/{sku}",
        path_parameters={"sku": ["[0-9]+"]},
        query_string_parameters={"warehouse": ["LON"]},
    )
).respond(
    HttpResponse(body='{"inStock": 3}')
)
```

**REST API**

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "method": "GET",
    "path": "/inventory/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] },
    "queryStringParameters": { "warehouse": ["LON"] }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

<!-- /tabs -->

Числовой товар в Лондоне подходит; буквенный код или отсутствие склада — нет:

```bash status=200,404,404
curl -i "http://localhost:1080/inventory/42?warehouse=LON"
curl -i "http://localhost:1080/inventory/abc?warehouse=LON"
curl -i http://localhost:1080/inventory/42
```

Сегмент `{name}` — параметр, только если `pathParameters` его называет. Без `pathParameters` символы `{` и `}` — часть
пути, сравниваемая как текст и как регулярное выражение, так что `/inventory/{sku}` тогда подходит только под буквальный
путь `/inventory/{sku}`, а `/v{2}` подходит под `/vv`. Чтобы сопоставить один сегмент, содержащий несколько значений,
например `/reports/2026-01-15`, дайте всему сегменту один параметр с регулярным выражением
(`"date": ["[0-9]+-[0-9]+-[0-9]+"]`).

## Как сравниваются значения

Везде, где matcher содержит значение (метод, путь, параметр, заголовок или cookie, их имя или значение), значение можно
записать в таких формах:

| Форма | Пример | Подходит |
| --- | --- | --- |
| Текст | `"LON"` | ровно этот текст |
| Регулярное выражение | `"[A-Z]{3}"` | текст, под который подходит всё выражение; текстовая форма тоже пробуется, так что обычный текст не нужно экранировать |
| Отрицание, `!` в начале | `"!LON"` | любое значение, под которое не подходит остальное |
| Необязательное имя, `?` в начале | `"?page"` | ключ, который может отсутствовать, но при наличии должен подходить (параметры запроса, заголовки, cookie) |
| JSON Schema | `{ "schema": { "type": "integer" } }` | значение, которое принимает схема (только значения, не имена) |
| Дата и время | `{ "after": "now -1 hours" }` | значение, читаемое как дата и время, которое сравнивается как задано ([ниже](#сравнение-дат-и-времени)) |

Метод и путь принимают те же формы. Этот matcher подходит под любой метод, кроме `GET`, на любом пути вне `/inventory/`:

```json expectation
{
  "httpRequest": { "method": "!GET", "path": "!/inventory/.*" },
  "httpResponse": { "statusCode": 405 }
}
```

Регулярное выражение для метода, `"P(UT|ATCH)"`, подходит под `PUT` и `PATCH`. Чтобы отрицать целый matcher, а не одно поле,
задайте в matcher'е `"not": true`: `{ "not": true, "path": "/inventory/.*" }` подходит под каждый запрос вне `/inventory/`.

## Сопоставление параметров запроса

`queryStringParameters` сопоставляет имя со значениями, которые могут для него встретиться. Имена и значения принимают все
формы выше:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "warehouse": ["[A-Z]{3}"],
      "?page": [{ "schema": { "type": "integer", "minimum": 1 } }]
    }
  },
  "httpResponse": { "body": "[{\"sku\": \"42\", \"inStock\": 3}]" }
}
```

Здесь `warehouse` должен состоять из трёх заглавных букв, а `page`, если есть, — быть положительным целым числом.
Параметры, которые matcher не называет, допустимы: `?warehouse=LON&sort=sku` подходит.

### Одно значение или каждое: `keyMatchStyle`

Параметр может встречаться больше одного раза (`?warehouse=LON&warehouse=PAR`). По умолчанию, `SUB_SET`, ключ подходит,
когда подходит хотя бы одно его значение. С `"keyMatchStyle": "MATCHING_KEY"` должно подойти каждое значение ключа:

```json expectation
{
  "httpRequest": {
    "path": "/inventory",
    "queryStringParameters": {
      "keyMatchStyle": "MATCHING_KEY",
      "warehouse": ["[A-Z]{3}"]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

`?warehouse=LON&warehouse=PAR` под него подходит; `?warehouse=LON&warehouse=42` — нет. `keyMatchStyle` относится к значениям
ключей, которые называет matcher, в обоих стилях: параметры, которых он не называет, по-прежнему допустимы. В `headers` и
`pathParameters` он работает так же. В Java оберните параметры:
`new Parameters(param(...)).withKeyMatchStyle(KeyMatchStyle.MATCHING_KEY)`; в Python —
`query_string_parameters_key_match_style="MATCHING_KEY"`.

## Сопоставление заголовков

`headers` работает как `queryStringParameters`, а имена заголовков сравниваются без учёта регистра:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": {
      "Accept": ["application/json"],
      "X-Trace.*": [""]
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

Вместо имени можно использовать регулярное выражение: `X-Trace.*` с пустым значением подходит под любой запрос с
заголовком, имя которого начинается с `X-Trace`. Ещё несколько форм matcher'а заголовка:

| Matcher | Подходит запросу |
| --- | --- |
| `"!Authorization": [".*"]` | без заголовка `Authorization`: типовой `401` для неаутентифицированных вызовов |
| `"X-Api-Version": ["!1"]` | с `X-Api-Version`, отличным от `1` (запрос без заголовка не подходит) |
| `"X-Api-Key\|Authorization": [".*"]` | с любым из заголовков или с обоими |
| `"Accept": ["accept:application/json"]` | чей заголовок `Accept` [допускает JSON](#согласование-содержимого-accept) |

### Согласование содержимого: `Accept`

Значение заголовка вида `accept:<media type>` подходит, когда заголовок `Accept` запроса считает этот тип приемлемым, как
настоящий сервис при согласовании содержимого: с весами `q` (`q=0` отвергает тип) и подстановками `type/*` и `*/*`.

```bash
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "path": "/inventory/42",
    "headers": { "Accept": ["accept:application/json"] }
  },
  "httpResponse": {
    "headers": { "Content-Type": ["application/json"] },
    "body": "{\"inStock\": 3}"
  }
}'
```

`Accept: */*` и `Accept: application/json;q=0.9, text/html` подходят; `Accept: text/html` и
`Accept: application/json;q=0` — нет:

```bash status=200,404,404
curl -i -H 'Accept: */*' http://localhost:1080/inventory/42
curl -i -H 'Accept: text/html' http://localhost:1080/inventory/42
curl -i -H 'Accept: application/json;q=0' http://localhost:1080/inventory/42
```

Значение без префикса `accept:` сравнивается как любое другое значение заголовка.

## Сопоставление cookie

`cookies` сопоставляет каждое имя cookie с одним значением в любой из форм выше. Здесь для корзины нужна cookie сессии из
восьми шестнадцатеричных цифр; cookie `ab` может отсутствовать, но если отправлена, должна быть `blue`:

```json expectation
{
  "httpRequest": {
    "path": "/basket",
    "cookies": {
      "session": "[0-9a-f]{8}",
      "?ab": "blue"
    }
  },
  "httpResponse": { "body": "{\"items\": []}" }
}
```

## Сравнение дат и времени

Значение параметра пути, параметра запроса, заголовка, cookie или поля формы можно сравнивать как дату и время, а не как
текст: вместо значения задайте объект с одним из `before`, `after` или `equalToDateTime`. Этот matcher подходит под запросы,
у которых `If-Modified-Since` лежит в прошлом, а параметр `from`, записанный как `dd/MM/yyyy`, — после 1 января 2026 года:

```json expectation
{
  "httpRequest": {
    "path": "/inventory/changes",
    "headers": { "If-Modified-Since": [{ "before": "now" }] },
    "queryStringParameters": {
      "from": [{ "after": "2026-01-01", "actualFormat": "dd/MM/yyyy" }]
    }
  },
  "httpResponse": { "body": "[]" }
}
```

Ожидаемое значение — одно из:

- `now` или `now` со смещением: `now -1 hours`, `now +3 days`, `now +1 months 2 days` либо период ISO-8601, например
  `now PT30M`. `now` читается при каждом запросе по часам сервера, так что он следует за [часами](clock-control.md), когда
  тест замораживает или переводит их;
- дата и время в ISO-8601 (`2026-10-21T15:00:00Z`, `2026-10-21T16:00:00+01:00`, `2026-10-21`), RFC 1123
  (`Wed, 21 Oct 2026 15:00:00 GMT`) либо секунды или миллисекунды эпохи.

Значение запроса может быть записано в любой из этих форм, если `actualFormat` не указывает какую именно. Необязательные
поля:

| Поле | Что делает | Пример |
| --- | --- | --- |
| `actualFormat` | Как запрос записывает значение: шаблон вроде `dd/MM/yyyy` либо `iso`, `rfc1123`, `epochSeconds`, `epochMillis`. Невозможные даты (30 февраля) никогда не подходят | `"dd/MM/yyyy"` |
| `truncateExpected` | Округляет ожидаемое значение вниз: `startOfMinute`, `startOfHour`, `startOfDay`, `first day of month`, `last day of month`, `first day of next month`, `first day of year`, `last day of year`, `first day of next year` | `"startOfDay"` |
| `truncateActual` | Округляет вниз значение запроса, с теми же именами | `"startOfDay"` |
| `applyTruncationLast` | `true` усекает `now` после прибавления смещения, а не до него | `true` |
| `zone` | Часовой пояс для значений без смещения, для усечения и для смещений в днях, месяцах и годах | `"Europe/London"` (по умолчанию UTC) |
| `not` | `true` инвертирует сравнение | `true` |

Значение запроса, которое нельзя прочитать как дату и время, не подходит никогда, даже с `not`. Ожидаемое значение, формат,
усечение или часовой пояс, которые сервер не может прочитать, отклоняются при создании ожидания с сообщением, называющим
их. Обычное строковое значение никогда не является matcher'ом даты и времени: `"before:2026-01-01"` — это текст. Даты
внутри тела JSON или XML сравниваются [matcher'ом тела JsonPath или XPath](body-matchers.md).

## Соединение и вызывающая сторона

### Протокол и TLS

`protocol` сопоставляет протокол, по которому пришёл запрос: `HTTP_1_1`, `HTTP_2` или `HTTP_3`. Сервер читает его из
соединения (ALPN для HTTP/2 и HTTP/3), а не из заголовка. `secure` равно `true` для запроса, пришедшего по TLS, и `false`
для пришедшего без него.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "protocol": "HTTP_2", "secure": true },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

### Адрес клиента

`clientIp` сопоставляет адрес, с которого пришёл запрос: один адрес (`127.0.0.1`) или диапазон CIDR (`10.0.0.0/8`,
`2001:db8::/32`), IPv4 или IPv6, с `!` в начале для любого другого адреса. Имя хоста или значение, не являющееся адресом,
отклоняется при создании ожидания.

```json expectation
{
  "httpRequest": { "path": "/inventory/42", "clientIp": "10.0.0.0/8" },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

Адрес — это TCP-пир соединения. За прокси, балансировщиком или ingress это адрес прокси: чтобы сопоставить исходного
клиента, сопоставляйте вместо этого его заголовок `X-Forwarded-For`. У соединения, начинающегося с заголовка протокола
PROXY, который сервер читает при включённом `transparentProxyEnabled` ([Конфигурация](configuration.md)), адрес — тот,
что назван в этом заголовке, а отправить его может любой клиент, поэтому считайте `clientIp` способом маршрутизации
тестового трафика, а не контролем доступа. IPv4-клиент на сокете IPv6 (`::ffff:10.1.2.3`) подходит под диапазоны IPv4.
Запрос с неизвестным адресом не подходит никогда, даже под отрицаемый диапазон; запросы HTTP/3 пока не несут адреса.
Клиент на той же машине, подключающийся к `localhost`, может прийти как `::1`, а не `127.0.0.1`.

### Токен вызывающей стороны: claims JWT

`jwt` сопоставляет claims токена JSON Web Token в заголовке запроса, по умолчанию в заголовке `Authorization` после
`Bearer `. Каждый claim — текст или регулярное выражение; `issuer`, `audience` и `algorithm` сопоставляют claims `iss` и
`aud` и `alg` токена. `header` и `scheme` читают токен из другого заголовка или после другого префикса.

```json expectation
{
  "httpRequest": {
    "path": "/inventory/42",
    "jwt": {
      "claims": { "sub": "checkout-service", "scope": ".*inventory:read.*" },
      "issuer": "https://auth.example.com",
      "algorithm": "RS256"
    }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

> [!WARNING]
> Подпись токена не проверяется: это маршрутизация тестового трафика по его claims, а не аутентификация.

Запрос без заголовка или с токеном, который нельзя прочитать, не подходит и не вызывает ошибки. Claim, которого нет в
токене, не подходит, кроме отрицаемого (`"role": "!admin"`), который подходит токену без этого claim.

### Ответ до прихода тела

`"respondBeforeBody": true` в matcher'е отправляет ответ, как только совпали заголовки запроса, до того как сервер прочитает
тело, как сервер, отклоняющий загрузку. Matcher не должен проверять тело, а действие должно быть ответом или ошибкой.
Сервер закрывает соединение после ответа (ответ несёт `Connection: close`, если не заданы `keepAliveOverride` или
`suppressConnectionHeader`, [Ответы](response-actions.md#настройка-соединения)) и читает и отбрасывает оставшуюся часть тела
до 5 секунд, так что клиент, отправляющий всё тело до чтения, всё равно получает ответ. Это относится к HTTP/1.1; по HTTP/2
запрос сопоставляется как обычно.

```json expectation
{
  "httpRequest": { "method": "POST", "path": "/inventory/42/photo", "respondBeforeBody": true },
  "httpResponse": { "statusCode": 413, "body": "photo too large" }
}
```

## Комбинации matcher

### Любой из нескольких: `anyOf`

`httpRequest` с `anyOf`, списком matcher'ов, подходит под запрос, под который подходит любой из них. Они пробуются по
порядку, и каждый может быть любым matcher'ом: полями, операцией OpenAPI, `if` или другим `anyOf`. С `"not": true` рядом он
подходит под запросы, под которые не подходит ни один из них. Этот matcher отвечает на старый и новый путь конечной точки
остатка:

```json expectation
{
  "httpRequest": {
    "anyOf": [
      { "method": "GET", "path": "/inventory/42" },
      { "method": "GET", "path": "/v2/stock/42" }
    ]
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

Когда запрос не подходит ни под один элемент, объяснение сервера о несовпадении называет элемент, оказавшийся ближе всего
(`anyOf.closestBranch`, счёт с 0), и его отличия ([Диагностика сопоставления](../../../guide/troubleshooting-matching.md)).

### If, then, else

`httpRequest` с `if`, `then` и необязательным `else` подходит под запрос, который подходит под `if` и `then`, либо не
подходит под `if` и подходит под `else`. Без `else` подходит запрос, не подходящий под `if`. Каждая ветвь — любой
matcher. Этот matcher подходит под `POST` на путь резервирования и под запрос с любым другим методом на путь остатка:

```json expectation
{
  "httpRequest": {
    "if": { "method": "POST" },
    "then": { "path": "/inventory/42/reserve" },
    "else": { "path": "/inventory/42" }
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}
```

## Сопоставление операций спецификации OpenAPI

Вместо полей matcher может содержать спецификацию OpenAPI 3: `specUrlOrPayload` со спецификацией и, при желании,
`operationId` для сопоставления одной из её операций (без него — каждой). Запрос подходит, когда соответствует методу,
пути, параметрам и телу операции так, как их описывает спецификация. Спецификация — это любое из:

- URL `http://` или `https://`, который загружает сервер;
- URL `file:` файла на диске сервера;
- путь, который ищется в корнях class path сервера (настройка `mockServer.classPath`, затем файловая система);
- сама спецификация в виде JSON-объекта или строки YAML или JSON.

Этот вариант содержит спецификацию сервиса склада прямо в тексте, как YAML, и сопоставляет её операцию `getStock` (сброс
убирает более ранние ожидания этой страницы):

```bash
curl -i -X PUT http://localhost:1080/mockserver/reset
curl -i -X PUT http://localhost:1080/mockserver/expectation -d '{
  "httpRequest": {
    "specUrlOrPayload": "openapi: 3.0.0\ninfo: { title: Inventory, version: \"1\" }\npaths:\n  /inventory/{sku}:\n    get:\n      operationId: getStock\n      parameters:\n        - { name: sku, in: path, required: true, schema: { type: string, pattern: \"^[0-9]+$\" } }\n      responses:\n        \"200\": { description: the stock level }\n",
    "operationId": "getStock"
  },
  "httpResponse": { "body": "{\"inStock\": 3}" }
}'
```

`GET /inventory/42` подходит под операцию; `GET /inventory/abc` нарушает шаблон `sku`, а `POST` — другая операция:

```bash status=200,404,404
curl -i http://localhost:1080/inventory/42
curl -i http://localhost:1080/inventory/abc
curl -i -X POST http://localhost:1080/inventory/42
```

Сервер превращает операцию в matcher'ы запроса того вида, что описан на этой странице, так что проверка, получение и очистка
по такому matcher'у работают как для любого другого, а [дашборд](dashboard.md) их показывает. Чтобы сразу создать ожидания
с примерами ответов для каждой операции спецификации, см. [OpenAPI и WSDL](openapi.md).

## Справочник

Поля matcher'а запроса, кроме тела:

| Поле | Сопоставляет | Формы значений |
| --- | --- | --- |
| `method` | метод | текст, regex, `!` |
| `path` | путь без запроса | текст, regex, `!` |
| `pathParameters` | сегменты `{name}` из `path` | имя и список значений; `keyMatchStyle` |
| `queryStringParameters` | параметры запроса | имя и список значений; `?name`, `!name`; `keyMatchStyle` |
| `headers` | заголовки, имена в любом регистре | как параметры запроса; значения `accept:` |
| `cookies` | cookie | имя и одно значение; `?name`, `!name` |
| `body` | тело | [Сопоставление тела запроса](body-matchers.md) |
| `secure` | TLS или нет | `true`, `false` |
| `protocol` | протокол | `HTTP_1_1`, `HTTP_2`, `HTTP_3` |
| `clientIp` | адрес клиента | адрес или диапазон CIDR, `!` |
| `jwt` | claims bearer-токена | `claims`, `issuer`, `audience`, `algorithm`, `header`, `scheme` |
| `keepAlive` | просил ли клиент держать соединение открытым | `true`, `false` |
| `respondBeforeBody` | (не проверка) ответить до чтения тела | `true` |
| `not` | инвертирует весь matcher | `true` |
| `anyOf`; `if`, `then`, `else` | комбинации | списки и объекты matcher'ов |
| `specUrlOrPayload`, `operationId` | операции OpenAPI | спецификация и id операции |

Значения каждого поля, кроме `secure`, `protocol`, `clientIp`, `keepAlive` и комбинаций, принимают
[формы выше](#как-сравниваются-значения): текст, регулярное выражение, `!`, а для значений параметров, заголовков и cookie —
ещё объекты JSON Schema и даты и времени.
