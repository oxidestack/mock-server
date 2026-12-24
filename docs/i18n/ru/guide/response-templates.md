# Шаблоны ответов

<!-- languages:begin -->
[English](../../../guide/response-templates.md) · **Русский** · [中文](../../zh/guide/response-templates.md) · [Español](../../es/guide/response-templates.md)
<!-- languages:end -->
<!-- translation of docs/guide/response-templates.md: d02a48986317 -->

Фиксированный ответ одинаково отвечает на каждый подходящий запрос. **Шаблон ответа** (response template) строит ответ
в момент прихода запроса, так что одно ожидание может вернуть id из пути, вернуть клиента, названного в теле, поставить
свежий номер заказа или задать заголовок `Expires` на час вперёд. Эта страница показывает, как написать шаблон, как
проверить его до использования и какие значения и помощники (helpers) шаблон может читать.

```mermaid
flowchart TD
    accTitle: Как mock-server отвечает по шаблону ответа
    R[Приходит GET /products/42] --> M[Совпадает ожидание с httpResponseTemplate]
    M --> T[Шаблон рендерится с запросом и помощниками]
    T --> P{Результат — корректный ответ?}
    P -->|да| S[Отправить его]
    P -->|нет, или шаблон упал| E[Ответить 500 с причиной]
```

Примеры имитируют сервис товаров и заказов магазина.

## Верните значение из запроса

Ожидание отвечает по шаблону через `httpResponseTemplate`: это `templateType`, `MUSTACHE` или `VELOCITY`, и `template`,
результат которого — ответ, записанный как JSON. Этот отвечает на `GET /products/{sku}` для любого номера, подставляя
номер в тело. Сегмент `{sku}` объявлен в `pathParameters`, благодаря чему его значение доступно шаблону:

<!-- tabs -->

**Java**

```java
import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpTemplate.template;

import org.mockserver.client.MockServerClient;
import org.mockserver.model.HttpTemplate;

MockServerClient mockServer = new MockServerClient("localhost", 1080);

mockServer
    .when(
        request()
            .withMethod("GET")
            .withPath("/products/{sku}")
            .withPathParameter("sku", "[0-9]+")
    )
    .respond(template(HttpTemplate.TemplateType.MUSTACHE, """
        {
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }"""));
```

**JavaScript**

```javascript
const { mockServerClient } = require('mockserver-client');

const mockServer = mockServerClient('localhost', 1080);

await mockServer.mockAnyResponse({
  httpRequest: {
    method: 'GET',
    path: '/products/{sku}',
    pathParameters: { sku: ['[0-9]+'] },
  },
  httpResponseTemplate: {
    templateType: 'MUSTACHE',
    template: `{
      'statusCode': 200,
      'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
    }`,
  },
});
```

**Python**

```python
from mockserver import MockServerClient, HttpRequest, HttpTemplate

mock_server = MockServerClient("localhost", 1080)

mock_server.when(
    HttpRequest(method="GET", path="/products/{sku}", path_parameters={"sku": ["[0-9]+"]})
).respond(
    HttpTemplate(
        template_type="MUSTACHE",
        template="""{
          'statusCode': 200,
          'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' }
        }""",
    )
)
```

**REST API**

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": {
    "method": "GET",
    "path": "/products/{sku}",
    "pathParameters": { "sku": ["[0-9]+"] }
  },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': { 'sku': '{{ request.pathParameters.sku.0 }}', 'name': 'Product {{ request.pathParameters.sku.0 }}' } }"
  }
}
EOF
```

<!-- /tabs -->

Теперь каждый номер товара получает свой ответ:

```bash
curl -s http://localhost:1080/products/42
```

```text
{
  "sku" : "42",
  "name" : "Product 42"
}
```

Результат шаблона может использовать одинарные кавычки, как здесь, или двойные. `body`, записанный как JSON-объект,
отправляется как JSON с `Content-Type: application/json`; `body`, записанный как строка, отправляется как этот текст.

## Постройте ответ из тела запроса

Шаблон может читать тело, генерировать значения и задавать заголовки. Этот отвечает на `POST /orders` кодом `201`, новым
id заказа, заголовком `Location`, построенным из адреса, которым воспользовался клиент, и клиентом из JSON-тела:

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "POST", "path": "/orders" },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "template": "#set($id = \"$uuid\"){ 'statusCode': 201, 'headers': { 'Location': [ '$request.baseUrl/orders/$id' ] }, 'body': { 'id': '$id', 'customer': '$jsonPath.find(\"$.customer\")', 'status': 'PENDING' } }"
  }
}
EOF
```

```bash
curl -i -X POST http://localhost:1080/orders -d '{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}]}'
```

```text
HTTP/1.1 201 Created
Location: http://localhost:1080/orders/3da98b2a-77e8-496a-ba0e-0f958e0d186f
connection: keep-alive
content-type: application/json; charset=utf-8
content-length: 100

{
  "id" : "3da98b2a-77e8-496a-ba0e-0f958e0d186f",
  "customer" : "c-1001",
  "status" : "PENDING"
}
```

`#set($id = "$uuid")` сохраняет один сгенерированный id, так что заголовок и тело несут один и тот же; `#set($id = $uuid)`
сохранил бы генератор, и каждое использование `$id` давало бы новый id. `$jsonPath.find` читает одно значение JSON-тела;
для большего разберите тело через `$json.parse($!request.body)` и пройдите по нему ([Velocity](#velocity)).

## Выберите движок

Оба движка видят один и тот же запрос и одних и тех же помощников. Они различаются тем, сколько логики допускают:

| | Mustache | Velocity |
| --- | --- | --- |
| Значение | `{{ request.path }}` | `$!request.path` |
| Отсутствующее значение | выводится как ничто | выводится как написано (`$request.pth`), если не написать `$!request.pth` |
| Условия | секция, которая выводится, когда значение задано или истинно | `#if`, `#elseif`, `#else` |
| Циклы | секция по списку | `#foreach`, диапазоны `[1..5]` |
| Переменные, арифметика | нет | `#set($total = $qty * $price)` |
| Помощник с аргументами | аргумент — содержимое секции: `{{#strings.uppercase}}abc{{/strings.uppercase}}` | вызов: `$strings.uppercase('abc')` |
| Экранирование | `{{ }}` экранирует HTML (`<` становится `&lt;`); `{{{ }}}` — нет | нет |

Выбирайте Mustache для шаблонов, которые только подставляют значения, и Velocity, когда шаблон принимает решения или
считает.

Шаблон типа `JAVASCRIPT` принимается, но этот сервер не выполняет JavaScript: запрос, которому он подходит, получает
`500` с текстом `JAVASCRIPT response template failed: JavaScript response templates require the GraalJS engine,
which is not on the classpath.` Пишите шаблон на Mustache или Velocity.

Шаблоны на JavaScript не запланированы; если они вам нужны, напишите в [Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas) или
откройте [issue](https://github.com/oxidestack/mock-server/issues).

## Проверьте шаблон до использования

`PUT /mockserver/template/test` рендерит шаблон по образцу запроса без создания ожидания и сообщает, что получилось или
где сломалось. Он рендерит теми же движками и с теми же ограничениями, что и при обслуживании, не меняет состояние
сценариев и не оставляет следа в журнале событий. Попробуйте шаблон с опечаткой:

```bash
curl -s -X PUT http://localhost:1080/mockserver/template/test --data-binary @- <<'EOF'
{
  "templateType": "VELOCITY",
  "template": "{ 'statusCode': 200, 'body': 'stock for $!request.queryStringParameters.sku[0] in $request.heders.host[0]' }",
  "request": { "method": "GET", "path": "/stock", "queryStringParameters": { "sku": ["42"] } }
}
EOF
```

```text
{
  "templateType" : "VELOCITY",
  "actionType" : "RESPONSE_TEMPLATE",
  "durationMillis" : 0,
  "valid" : true,
  "renderedResponse" : {
    "statusCode" : 200,
    "body" : "stock for 42 in $request.heders.host[0]"
  },
  "warnings" : [ {
    "message" : "$request.heders.host[0] did not resolve, so it was rendered as written (write $!{...} where a missing value should render nothing)",
    "line" : 1,
    "column" : 83
  } ]
}
```

Тело запроса принимает `templateType`, `template`, необязательный `request` (`httpRequest` ожидания; без него шаблон
видит `GET /`) и необязательный `actionType`: `RESPONSE_TEMPLATE` (по умолчанию) или `FORWARD_TEMPLATE` — для шаблона,
который строит запрос для пересылки. Параметры пути берутся из матчера ожидания, поэтому в пробном прогоне их нет:
пока тестируете, передавайте значение параметром запроса или заголовком.

| Поле ответа | Что оно сообщает |
| --- | --- |
| `valid` | `true`, когда результат — корректный ответ (или запрос, для шаблона пересылки) |
| `renderedResponse`, `renderedRequest` | что получилось из шаблона |
| `renderedOutput` | сырой результат, когда он некорректен; тогда `error.validationErrors` говорит почему |
| `error` | почему шаблон упал: `message` движка, а также `line` и `column`, где движок их даёт (Mustache даёт строку) |
| `warnings` | вероятные ошибки, которые не уронили шаблон: ссылка Velocity, выведенная как написано, переменная Mustache, которая ничего не дала (не более 20), `scenario.set`, который пробный прогон не применяет |
| `timedOut` | `true`, когда шаблон превысил лимит времени |
| `...Truncated` | `true`, когда текст обрезан: сообщения на 8 КБ, предупреждения на 1 КБ, результат на 64 КБ |

Одновременно идут не более двух пробных прогонов; третий получает `429`. При включённой [аутентификации control
plane](control-plane-auth.md) пробному прогону нужна роль, которой разрешено менять ожидания, поскольку он выполняет
присланный вами шаблон. [Дашборд](dashboard.md) запускает ту же проверку из шагов шаблона в редакторе ожидания, по
запросу, который получил сервер, а инструмент MCP `test_template` запускает её для ИИ-ассистента.

## Храните шаблон в файле

Длинный шаблон удобнее править в отдельном файле. `templateFile` называет его вместо `template`; файл читается из
корней class path ([Конфигурация](configuration.md)), а затем из файловой системы относительно каталога, где работает
сервер. Если заданы оба, используется `template`.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/{id}", "pathParameters": { "id": ["[0-9]+"] } },
  "httpResponseTemplate": {
    "templateType": "VELOCITY",
    "templateFile": "templates/order.vm"
  }
}
```

В JSON-файле, который сервер загружает при старте ([Инициализация ожиданий](initializing-expectations.md)), шаблон,
записанный в тексте, — одна JSON-строка: перевод строки в нём пишется `\n`. `templateFile` сохраняет такие шаблоны
читаемыми.

### Шаблонизируйте файл тела

Ответ, телом которого служит файл (`"type": "FILE"`), может отрендерить этот файл как шаблон: добавьте в тело
`templateType`. Статус и заголовки остаются как написаны; рендерится только содержимое файла.

```json
{
  "httpRequest": { "method": "GET", "path": "/orders/1001/receipt" },
  "httpResponse": {
    "statusCode": 200,
    "body": {
      "type": "FILE",
      "filePath": "responses/receipt.json",
      "templateType": "MUSTACHE",
      "contentType": "application/json"
    }
  }
}
```

Если `responses/receipt.json` содержит `{ "order": "{{ request.path }}" }`, запрос получает
`{ "order": "/orders/1001/receipt" }`.

### Выберите файл по запросу

Если добавить `"templatedFilePath": true`, путь к файлу тоже становится шаблоном и рендерится тем же движком, так что
одно ожидание отдаёт разный файл на каждый запрос. `GET /customers/alice` получает `responses/alice.json`:

```json
{
  "httpRequest": {
    "method": "GET",
    "path": "/customers/{name}",
    "pathParameters": { "name": ["[a-z0-9_-]+"] }
  },
  "httpResponse": {
    "body": {
      "type": "FILE",
      "filePath": "responses/{{ request.pathParameters.name.0 }}.json",
      "templateType": "MUSTACHE",
      "templatedFilePath": true,
      "contentType": "application/json"
    }
  }
}
```

В Velocity запишите путь как `responses/$!{request.pathParameters['name'][0]}.json`: фигурные скобки заканчивают
выражение перед `.json`. В Java — `FileBody.file(path, MediaType.APPLICATION_JSON, TemplateType.MUSTACHE)
.withTemplatedFilePath(true)`; в Python — `Body.file(..., templated_file_path=True)`; в JavaScript — поле
`templatedFilePath`.

Поскольку часть пути приходит из запроса, сервер держит его внутри одного каталога: фиксированной части `filePath`
до первого выражения шаблона, до её последнего `/` (выше это `responses/`). Путь, который начинается с выражения или
имеет перед ним только `/`, `./` либо диск вроде `C:/`, отвергается. Часть, которую даёт запрос, отвергается, если она:

- содержит сегмент `.` или `..`, начинается с `/` или имеет пустой сегмент (`//`);
- содержит `\`, `:` или `%` (пути Windows, буквы дисков, закодированный обход каталогов);
- содержит управляющий символ или разделитель строк;
- ведёт через символическую ссылку к файлу вне каталога.

Отвергнутый путь и отрендеренный путь, файла по которому нет, получают `500`; путь записывается только в журнал сервера.
Без `templatedFilePath` `filePath` используется как написан, даже если в нём есть `{{` или `$`. Шаблонизированный путь
шаблонизирует и содержимое файла, поэтому применяйте его для текстовых файлов.

Тела-файлы читает небольшой собственный пул потоков, так что медленный диск задерживает только эти ответы. Когда в
очереди больше 1000 чтений, очередное получает `503` с `Retry-After: 1` и учитывается в метрике
`mock_server_overload_rejections` с `reason="file_bodies"`.

## Переиспользуйте шаблон с параметрами

Шаблон может нести `parameters` — JSON-объект, который он читает как `parameters`. Один и тот же текст шаблона тогда
обслуживает несколько ожиданий, у каждого свои значения. Значение может быть текстом, числом, булевым значением,
списком или объектом.

```bash status=201
curl -i -X PUT http://localhost:1080/mockserver/expectation --data-binary @- <<'EOF'
{
  "httpRequest": { "method": "GET", "path": "/promotions" },
  "httpResponseTemplate": {
    "templateType": "MUSTACHE",
    "template": "{ 'statusCode': 200, 'body': '{{ parameters.banner }}: {{#parameters.skus}}{{.}}{{^-last}}, {{/-last}}{{/parameters.skus}}' }",
    "parameters": { "banner": "Winter sale", "skus": ["42", "7"] }
  }
}
EOF
```

```bash
curl -s http://localhost:1080/promotions; echo
```

```text
Winter sale: 42, 7
```

Velocity читает их как `$parameters.banner` и `$parameters.skus[0]`. У шаблона без параметров нет переменной
`parameters`: пишите `$!parameters.banner` в Velocity там, где отсутствующее значение должно выводиться как ничто.
Шаблон не может менять свои параметры. Параметры работают в шаблонах ответа, шаблонах пересылки, шаблоне ответа
переопределённой пересылки и шаблонах вебхуков. В Java задавайте их через `.withParameter("banner", "Winter
sale")` или `.withParameters(map)`; в Python — `parameters` или `with_parameter`; в JavaScript — поле `parameters`.

## Что должен выдать шаблон

Результат шаблона ответа — ответ в виде JSON: поля `httpResponse` ожидания, такие как `statusCode`, `reasonPhrase`,
`headers`, `cookies`, `body` и `delay`. Шаблон пересылки (`httpForwardTemplate`,
[Пересылка](creating-expectations.md)) так же выдаёт запрос: `method`, `path`, `headers`, `body` и остальное из
`httpRequest`.

Шаблоны рендерятся и там, где ответ — поток: `httpSseResponse` или `httpWebSocketResponse` с `templateType`
рендерит каждое событие или сообщение по запросу, а потоковый ответ gRPC рендерит каждое сообщение, у которого он задан
([Создание ожиданий](creating-expectations.md)). Вебхуки и
[действия до и после ответа](before-and-after-actions.md) рендерят свои запросы теми же движками.

## Когда шаблон падает

Шаблон падает, если не разбирается, выбрасывает исключение, превышает лимит времени или выдаёт результат, который не
является корректным ответом. Запрос тогда получает `500` с заголовком `x-mockserver-template-error: true` и текстовым
телом, которое называет движок и говорит, что пошло не так:

```text
MUSTACHE response template rendered output that is not a valid response: 1 error:
 - $.statusCode: string found, integer expected
```

Сбой разбора или выполнения даёт сообщение движка и, где он знает, место в вашем шаблоне: `at template
line 1, column 27`. Журнал записывает каждый сбой.

Тело может цитировать части шаблона. Если вызывающие ваш мок не должны его видеть, запустите сервер с
`templateFailureAsServerError=false` ([Конфигурация](configuration.md)): упавший шаблон ответа тогда получает `404`,
как будто ни одно ожидание не совпало; упавший шаблон пересылки — `502`.

**Лимиты времени.** Шаблон Velocity останавливается через `velocityTemplateExecutionTimeout` миллисекунд (по умолчанию
`5000`; `0` — без лимита); проверка делается на каждой итерации `#foreach`, вызове макроса, `#parse`, `#evaluate` и
блоке `#define`. Один долгий вызов внутри шаблона остановить на середине нельзя, а у Mustache, в котором нет
собственных циклов, лимита нет ([Конфигурация](configuration.md)).

## Справочник

### Запрос

Каждый шаблон видит запрос как `request`:

| Поле | Mustache | Velocity | Примечания |
| --- | --- | --- | --- |
| метод | `{{ request.method }}` | `$!request.method` | |
| путь | `{{ request.path }}` | `$!request.path` | |
| параметр пути | `{{ request.pathParameters.sku.0 }}` | `$!request.pathParameters.sku[0]` | объявлен в `pathParameters` матчера |
| группа regex пути | `{{ request.pathGroups.1 }}` | `$!request.pathGroups[1]` | когда матчер пути — регулярное выражение с группами; `0` — всё совпадение |
| именованная группа regex | `{{ request.namedPathGroups.sku }}` | `$!request.namedPathGroups.sku` | `(?<sku>[0-9]+)` в матчере пути |
| параметр запроса | `{{ request.queryStringParameters.currency.0 }}` | `$!request.queryStringParameters.currency[0]` | |
| заголовок | `{{ request.headers.host.0 }}` | `$!request.headers.host[0]` | имена заголовков в любом регистре; другие имена — точно |
| cookie | `{{ request.cookies.session }}` | `$!request.cookies.session` | одно значение на имя |
| тело | `{{ request.body }}` | `$!request.body` | тело как текст; двоичное тело — как base64 |
| тело как base64 | `{{ request.bodyAsBase64 }}` | `$!request.bodyAsBase64` | пусто без тела |
| поле формы | `{{ request.formData.name.0 }}` | `$!request.formData.name[0]` | тело `application/x-www-form-urlencoded` |
| часть multipart | `{{ request.parts.file.0.filename }}` | `$!request.parts.file[0].filename` | тело `multipart/form-data` |
| схема | `{{ request.scheme }}` | `$!request.scheme` | `https` по TLS, иначе `http` |
| хост, порт | `{{ request.host }}`, `{{ request.port }}` | `$!request.host`, `$!request.port` | из заголовка `Host` (`:authority` в HTTP/2 и 3); иначе локальный адрес |
| базовый URL | `{{ request.baseUrl }}` | `$!request.baseUrl` | схема и authority, например `http://shop.example.com` |
| защищённое | `{{ request.secure }}` | `$!request.secure` | `true` по TLS |
| keep-alive | `{{ request.keepAlive }}` | `$!request.keepAlive` | |
| удалённый адрес | `{{ request.remoteAddress }}` | `$!request.remoteAddress` | TCP-партнёр |
| сертификаты клиента | `{{ request.clientCertificateChain }}` | `$!request.clientCertificateChain` | при взаимном TLS; у каждого есть `issuerDistinguishedName`, `subjectDistinguishedName`, `serialNumber`, `signatureAlgorithmName`, `certificate` |
| id запроса | `{{ request.id }}` | `$!request.id` | id, под которым сервер записывает запрос в журнал |

- `host`, `port` и `baseUrl` берутся из заголовка `Host`, который задаёт клиент: это ввод клиента.
  `X-Forwarded-Host` и `X-Forwarded-Proto` не читаются, поэтому за прокси, завершающим TLS, схема — `http`.
- У части multipart есть `name`, `filename`, `contentType`, `headers`, `body` и `bodyAsBase64`; имя может повторяться.
  Тело формы или multipart больше 10 МиБ, больше 1000 полей формы или больше 100 частей дают пустую карту и записанное
  в журнал предупреждение, о котором сообщает пробный прогон; так же ведёт себя тело, которое не удаётся декодировать.
- Тело, отправленное без `Content-Type` и не являющееся корректным UTF-8, отдаётся как base64; отправьте `charset`,
  чтобы получить его как текст.
- Сервер вычисляет эти поля, только когда шаблон их читает.

Карты `headers`, `pathParameters`, `queryStringParameters` и `formData` хранят список значений на имя; `cookies` — одно.
Помимо поиска по имени, у каждой карты есть `entrySet` (записи с `key` и `value`), `values` и `keySet`:

```text
{{#request.headers.entrySet}}{{ key }}={{ value.0 }} {{/request.headers.entrySet}}
#foreach($name in $request.headers.keySet())$name #end
```

### Генерируемые значения

| Переменная | Значение |
| --- | --- |
| `now_iso_8601` | время в виде `2026-12-01T22:02:38.385516Z` |
| `now_epoch` | время в секундах с 1970 года |
| `now_rfc_1123` | время в виде `Tue, 1 Dec 2026 22:02:38 GMT` |
| `uuid` | случайный UUID |
| `rand_int_10`, `rand_int_100` | случайное целое от `0` до `9` или до `99` |
| `rand_bytes_16`, `_32`, `_64`, `_128` | столько случайных байт в base64 |
| `hostname` | переменная окружения `HOSTNAME`, иначе имя машины |

Каждое использование даёт новое значение. В Velocity `#set($id = "$uuid")` сохраняет одно, чтобы использовать дважды.
Время берётся из часов сервера, которые тест может заморозить или сдвинуть ([Управление часами](clock-control.md)).
`hostname` — внутреннее имя сервера, например имя пода: его видит каждый, кто вызывает ожидание.

### Помощники

Помощники — это объекты с методами, одинаковые в обоих движках. Velocity вызывает метод с аргументами:
`$strings.uppercase('abc')`. Mustache вызывает метод без аргументов по имени, `{{ dates.rfc1123 }}`; если помощнику
нужно одно значение, он читает его из секции, как указано ниже.

#### `strings`

| Метод | Результат |
| --- | --- |
| `trim(s)`, `capitalize(s)`, `uppercase(s)`, `lowercase(s)` | `capitalize('hello')` → `Hello` |
| `urlEncode(s)`, `urlDecode(s)` | `urlEncode('a=b')` → `a%3Db` |
| `base64Encode(s)`, `base64Decode(s)` | `base64Encode('hello')` → `aGVsbG8=` |
| `substringBefore(s, sep)`, `substringAfter(s, sep)` | `substringAfter('a-b', '-')` → `b` |
| `length(s)`, `contains(s, part)` | `contains('hello', 'ell')` → `true` |
| `replace(s, target, replacement)` | `replace('hello', 'l', 'r')` → `herro` |

#### `jsonTransform`

Работает с JSON-текстом, например `$!request.body`.

| Метод | Результат |
| --- | --- |
| `merge(a, b)` | `merge('{"a":1}', '{"b":2}')` → `{"a":1,"b":2}`; поля `b` берут верх |
| `field(json, name)` | `field('{"name":"test"}', 'name')` → `test` |
| `remove(json, name)` | `remove('{"a":1,"b":2}', 'a')` → `{"b":2}` |
| `arrayAdd(array, element)` | `arrayAdd('[1,2]', '3')` → `[1,2,3]` |
| `sort(array, field)` | `sort('[{"n":"b"},{"n":"a"}]', 'n')` → `[{"n":"a"},{"n":"b"}]` |
| `size(array)` | `size('[1,2,3]')` → `3` |
| `prettyPrint(json)` | JSON с отступами |

#### `dates`

Текущее время по часам сервера или переданная вами дата. Без даты метод работает с текущим моментом в UTC и возвращает
текст:

| Метод | Результат |
| --- | --- |
| `format(pattern)` | сейчас в виде шаблона (`yyyy-MM-dd`) либо `iso`, `rfc1123`, `epochSeconds`, `epochMillis` |
| `plusSeconds(n)`, `plusMinutes(n)`, `plusHours(n)`, `plusDays(n)` и методы `minus` | сдвинутое «сейчас» в формате ISO-8601 |
| `epochSeconds()`, `epochMillis()`, `epochSecondsPlus(n)`, `epochSecondsMinus(n)` | «сейчас» в виде эпохальных чисел |
| `rfc1123()` | «сейчас» в формате даты HTTP, для `Expires` или `Last-Modified` |

Эти принимают дату и возвращают дату, у которой есть свои методы, так что вызовы можно цеплять:
`$dates.parse($!request.headers.date[0]).plusDays(1).startOfDay().rfc1123()`.

| Метод | Пример |
| --- | --- |
| `now()`, `now(zone)` | `$dates.now('Europe/London').format('HH:mm')` |
| `parse(date)`, `parse(text, pattern)`, `parse(text, pattern, zone)` | `parse('21/10/2026', 'dd/MM/yyyy')` → `2026-10-21T00:00:00Z` |
| `format(date, pattern)`, `format(date, pattern, zone)` | `format('2026-10-21T15:04:05Z', 'HH:mm', 'America/New_York')` → `11:04` |
| `offset(date, amount)` | `offset('2026-10-21T15:04:05Z', '-2 hours')` → `2026-10-21T13:04:05Z`; также периоды вроде `P1D` |
| `truncate(date, truncation)` | `truncate('2026-10-21T15:04:05Z', 'firstDayOfNextMonth')` → `2026-11-01T00:00:00Z` |
| `withZone(date, zone)` | `withZone('2026-10-21T15:04:05Z', 'Asia/Tokyo')` → `2026-10-22T00:04:05+09:00` |
| `rfc1123(date)` | `rfc1123('2026-10-01T09:00:00Z')` → `Thu, 01 Oct 2026 09:00:00 GMT` |
| `epochSeconds(date)`, `epochMillis(date)` | `epochSeconds('2026-10-21T15:04:05Z')` → `1792595045` |

У возвращённой даты есть `plusSeconds` … `plusYears` и методы `minus`, `offset`, усечения
`startOfSecond`, `startOfMinute`, `startOfHour`, `startOfDay`, `firstDayOfMonth`, `lastDayOfMonth`,
`firstDayOfNextMonth`, `firstDayOfYear`, `lastDayOfYear`, `firstDayOfNextYear` и `truncate(name)`, а также выводы
`format`, `iso`, `rfc1123`, `epochSeconds`, `epochMillis`, `withZone`, `isBefore` и `isAfter`.

- Дата — это текст ISO-8601 (`2026-10-21T15:04:05Z`, `2026-10-21`; без смещения читается как UTC), текст RFC 1123,
  секунды или миллисекунды эпохи (меньше 100 000 000 000 — секунды) либо `now`. Любому другому тексту нужен его
  [шаблон](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/time/format/DateTimeFormatter.html#patterns),
  и это должна быть реальная дата: `2026-02-30` не проходит.
- Зона — это регион (`Europe/London`), смещение (`+01:00`) или `UTC`. Сдвиг на месяцы за конец месяца даёт его последний
  день: 31 января плюс один месяц — 28 февраля. Названия месяцев и дней — английские.
- Пустая или недопустимая дата, шаблон, зона, смещение или усечение роняет шаблон с сообщением, где перечислено, что
  допустимо.

Mustache цепляет методы без аргументов, `{{ dates.now.startOfDay.rfc1123 }}`, а дату с параметрами передаёт в секции
`dates.render`: сначала дата, затем параметры через `|`, применяемые по порядку, `format=` — последним:

```text
{{#dates.render}}now|offset=1 hours|format=rfc1123{{/dates.render}}
{{#dates.render}}2026-10-21T15:04:05Z|truncate=firstDayOfMonth|offset=-1 days{{/dates.render}}
```

Параметры: `pattern=` (как записана дата), `zone=`, `offset=`, `truncate=` и `format=`. Вторая строка рендерит
`2026-09-30T00:00:00Z`, последний день предыдущего месяца. Значение, выведенное в секцию и содержащее `|`, роняет
шаблон.

#### `calc`

| Метод | Результат |
| --- | --- |
| `randomInt(min, max)` | целое от `min` до `max` включительно |
| `randomDouble()`, `randomDouble(min, max)` | дробное от `0.0` до `1.0` или в заданном диапазоне |
| `abs(n)`, `min(a, b)`, `max(a, b)` | `max(3, 7)` → `7` |
| `round(n, places)`, `ceil(n)`, `floor(n)` | `round(3.14159, 2)` → `3.14`; `ceil(3.1)` → `4.0` |
| `format(n, pattern)` | `format(1234.5, '#,##0.00')` → `1,234.50` |

#### `faker`

Правдоподобные фиктивные данные из [DataFaker](https://www.datafaker.net/documentation/providers/): имена, адреса,
интернет, компании, финансы и многое другое.

| Velocity | Mustache |
| --- | --- |
| `$faker.name().fullName()` | `{{ faker.name.fullName }}` |
| `$faker.internet().emailAddress()` | `{{ faker.internet.emailAddress }}` |
| `$faker.address().city()` | `{{ faker.address.city }}` |
| `$faker.number().numberBetween(1, 100)` | — |
| `$faker.locale('de-DE').name().fullName()` | `{{ faker.locale.de-DE.name.fullName }}` |

Локаль — это язык (`de`) или язык и страна (`de-DE`, `pt-BR`). Страна без данных откатывается на свой язык; язык без
данных даёт английский и запись предупреждения в журнал, так что локаль из `Accept-Language` безопасна.
`templateFakerSeed` ([Конфигурация](configuration.md)) делает значения повторяющимися от прогона к прогону.

#### `crypto`, `regex`, `html`

| Метод | Результат |
| --- | --- |
| `crypto.md5(s)`, `sha1(s)`, `sha256(s)`, `sha512(s)` | дайджест в hex нижнего регистра: `sha256('hello')` → `2cf24dba5f…9824` |
| `crypto.hmacSha256(key, data)` | подпись в hex нижнего регистра |
| `regex.matches(s, pattern)` | `true`, когда шаблон совпадает в любом месте |
| `regex.replaceAll(s, pattern, replacement)` | `replaceAll('foo123bar', '[0-9]+', 'NUM')` → `fooNUMbar`; `$1` ссылается на группу |
| `regex.group(s, pattern, n)` | группа `n` первого совпадения: `group('user-42', 'user-([0-9]+)', 1)` → `42`; пусто без совпадения |
| `html.escape(s)`, `html.unescape(s)` | `escape('<a> & <b>')` → `&lt;a&gt; &amp; &lt;b&gt;` |

Они принимают аргументы, поэтому предназначены для Velocity.

#### `csv`, `xpath`, `yaml`

| Метод | Результат |
| --- | --- |
| `csv.parse(text)` | строки полей: `parse('a,b\n1,2')` → `[[a, b], [1, 2]]` |
| `csv.row(list)` | одна строка, с кавычками где нужно: `row(['a', 'b,c'])` → `a,"b,c"` |
| `xpath.evaluate(xml, expression)` | `evaluate('<o><id>42</id></o>', '/o/id')` → `42`; пусто, если что-то из двух недопустимо |
| `xpath.formatXml(xml)` | XML с отступом в два пробела |
| `yaml.toJson(yaml)` | `toJson('name: Bob')` → `{"name":"Bob"}` |
| `yaml.parse(yaml, field)` | поле верхнего уровня: `parse('name: Bob', 'name')` → `Bob`; объект или список — как JSON |

Разборщик XML отвергает DOCTYPE и внешние сущности. `formatXml` роняет шаблон на тексте, который не является
well-formed, при вложенности больше 256 уровней или результате больше чем вчетверо длиннее входа (и больше 64 КиБ).
В Mustache — `{{#xpath.formatXml}}{{{ request.body }}}{{/xpath.formatXml}}`, с тройными скобками, чтобы тело не
экранировалось заранее.

#### `lists`

| Метод | Результат |
| --- | --- |
| `pickRandom(a, b, …)` или `pickRandom(list)` | одно случайное значение |
| `array(a, b, …)` | значения как список |
| `arrayJoin(separator, a, b, …)` или `arrayJoin(separator, list)` | `arrayJoin(', ', $lists.array('a', 'b'))` → `a, b` |
| `range(from, to)` | `range(1, 3)` → `[1, 2, 3]`; `range(3, 1)` считает вниз; граница может быть текстом из запроса |

В списке не больше 10 000 значений. В Mustache значения — это содержимое секции, разделённое `|`:
`{{#lists.pickRandom}}red|green|blue{{/lists.pickRandom}}`, `{{#lists.arrayJoin}}, |a|b|c{{/lists.arrayJoin}}`
(сначала разделитель), а диапазон задаётся в имени: `{{#lists.range.1.5}}{{.}}{{/lists.range.1.5}}`.

#### `jwt`

`$jwt.generate()` даёт JWT, подписанный RS256 ключом, который генерирует сервер, с субъектом, издателем, аудиторией и
временем действия; `$jwt.generate({'sub': 'c-1001'})` задаёт ваши собственные claims. `$jwt.jwks()` даёт набор ключей
для проверки. В Mustache `{{ jwt }}` — это токен, а `{{{ jwt.jwks }}}` — набор ключей.

#### `systemValue`

Читает переменную окружения, `systemValue.env('APP_REGION')`, или системное свойство,
`systemValue.property('app.version')`; в Mustache — `{{#systemValue.env}}APP_REGION{{/systemValue.env}}`. Читаются
только имена из `templateSystemValueAllowList` ([Конфигурация](configuration.md)), точные или как префикс,
заканчивающийся на `*`; по умолчанию список пуст, и любое другое имя даёт пустое значение (и одно предупреждение в
журнале). Собственные настройки сервера (`mockserver.*`, `MOCKSERVER_*`) и пароли `javax.net.ssl` не читаются никогда.
Значения из списка видит любой, кто может создать ожидание, вызвать его или прочитать журнал: никогда не вносите в
список секреты.

#### `scenario`

`$scenario.get('Order1001')` читает состояние сценария или захваченное значение, `$scenario.set('Order1001', 'Paid')`
переводит сценарий, а `$scenario.matches('Order1001', 'Paid')` проверяет его; в Mustache есть
`{{#scenario.get}}Order1001{{/scenario.get}}` ([Сценарии с состоянием](stateful-scenarios.md)).

#### `ext`

Недоступно: помощники под `ext` приходят из расширений, а это классы Java, и этот сервер их не загружает
([расхождения](../../../divergences.md)).

### Mustache

- `{{ name }}` выводит значение с экранированием HTML; `{{{ name }}}` выводит как есть. Имя, которое не
  разрешилось, выводится как ничто.
- `{{#name}} … {{/name}}` — **секция**: для списка выводится по разу на элемент, с элементом в роли контекста; для
  `false`, пустого значения или отсутствующего имени — не выводится вовсе; для всего остального — один раз, с ним как
  контекстом.
- `{{^name}} … {{/name}}` — **инвертированная секция**: выводится, когда имя отсутствует, ложно, пусто или это пустой
  список.
- Внутри списка: `{{.}}` или `{{ this }}` — элемент, `-first` и `-last` истинны на первом и последнем элементе, а
  `-index` считает с `1`.
- `{{#jsonPath}}$.items{{/jsonPath}}` вычисляет [JsonPath](https://github.com/json-path/JsonPath) на JSON-теле;
  следующий `{{ jsonPathResult }}` выводит одиночный результат, а `{{#jsonPathResult}} … {{/jsonPathResult}}`
  обходит список.
- `{{#xPath}}/order/id{{/xPath}}` выводит текст по XPath на XML-теле.

Для тела `{"customer": "c-1001", "items": [{"sku": "42", "qty": 2}, {"sku": "7", "qty": 1}]}` эта строка выводит
`42x2, 7x1 for c-1001`:

```text
{{#jsonPath}}$.items{{/jsonPath}}{{#jsonPathResult}}{{sku}}x{{qty}}{{^-last}}, {{/-last}}{{/jsonPathResult}} for {{#jsonPath}}$.customer{{/jsonPath}}{{jsonPathResult}}
```

### Velocity

- `$name` выводит значение, а ссылка, которая не разрешилась, выводится как написана; `$!name` выводит её как ничто.
  `${name}` и `$!{name}` заканчивают имя там, где сразу следует текст.
- `#set($total = $qty * $price)` задаёт переменную; `+ - * / %` — арифметика.
- `#if(cond) … #elseif(cond) … #else … #end`, с `==`, `!=`, `<`, `>`, `&&`, `||` и `!`.
- `#foreach($item in $list) … #end`; внутри доступны `$foreach.hasNext`, `$foreach.count` (с 1) и `$foreach.index`
  (с 0). `[1..5]` — диапазон.
- `$jsonPath.find('$.customer')` и `$xPath.find('/order/id')` читают одно значение тела; пусто, когда путь или
  выражение не совпало.
- Инструменты: `$json.parse(text)` и `$xml.parse(text)` (с `$xml.find(xpath)`) разбирают тело для обхода,
  `$math` (`$math.pow(2, 3)`, `$math.max(3, 10)`), `$number.format('#0.0', $n)`, `$esc.html(s)`,
  `$display.truncate(s, n)`, `$collection` и `$date`.

Этот шаблон отвечает на заказ строкой на каждый товар или `400`, если товаров нет:

```text
#set($order = $json.parse($!request.body))
#if($order.items.size() > 0)
{ 'statusCode': 200, 'body': '#foreach($item in $order.items)$item.sku x $item.qty#if($foreach.hasNext), #end#end' }
#else
{ 'statusCode': 400, 'body': 'an order needs at least one item' }
#end
```

### Безопасность

Шаблон — это код, который может прислать любой, кто способен создать ожидание. До внутренностей сервера он не
дотягивается: `velocityDisallowClassLoading` по умолчанию `true`, а при `false` сервер предупреждает и оставляет шаблоны
Velocity в песочнице, так как загружать классы Java нечему. `velocityDisallowedText` и `mustacheDisallowedText`
отвергают шаблоны, содержащие названный вами текст
([Конфигурация](configuration.md)).
Переменные окружения и системные свойства недоступны, кроме как через [`systemValue`](#systemvalue). Чтобы вообще
не дать недоверенным вызывающим создавать шаблонизированные ожидания, включите
[аутентификацию control plane](control-plane-auth.md).

## Что дальше

| Чтобы | Читайте |
| --- | --- |
| перенести значение из одного запроса в более поздний шаблон | [Сценарии с состоянием](stateful-scenarios.md) |
| отправить запрос до или после ответа, построенный из шаблона | [Действия до и после ответа](before-and-after-actions.md) |
| заморозить время, которое видят шаблоны | [Управление часами](clock-control.md) |
| задать лимиты времени и настройки помощников | [Конфигурация](configuration.md) |
